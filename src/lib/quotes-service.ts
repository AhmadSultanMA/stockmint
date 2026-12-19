import { PrismaClient, type QuoteSource as PrismaQuoteSource } from '@prisma/client';
import type { DailyQuoteDTO, QuoteSource } from './types';

const globalForPrisma = globalThis as unknown as {
  __stockmintPrisma?: PrismaClient;
  __stockmintMemoryQuotes?: Map<string, StoredQuoteRecord>;
  __stockmintPendingSymbols?: Set<string>;
  __stockmintFxCache?: FxSnapshot | null;
  __stockmintInFlightRefresh?: Promise<CronRefreshSummary> | null;
  __stockmintInFlightSymbolHydrate?: Map<string, Promise<StoredQuoteRecord>>;
  __stockmintDbBackoffUntilMs?: number;
};

function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.__stockmintPrisma) {
    globalForPrisma.__stockmintPrisma = new PrismaClient({
      log: [],
    });
  }
  return globalForPrisma.__stockmintPrisma;
}

export interface StoredQuoteRecord {
  symbol: string;
  priceNative: number;
  currency: string;
  priceIDR: number;
  dividendYieldPct: number;
  fxRateToIDR: number;
  source: QuoteSource;
  fetchedAt: Date;
  nextRefreshAt: Date;
}

interface FxSnapshot {
  ratesFromUsd: Record<string, number>;
  usdToIdr: number;
  fetchedAtMs: number;
  expiresAtMs: number;
  source: 'live' | 'fallback';
}

export interface QuoteStoreAdapter {
  findMany(symbols: readonly string[]): Promise<{
    records: StoredQuoteRecord[];
    storage: 'database' | 'memory-fallback';
  }>;
  findDueForRefresh(
    now: Date,
    force: boolean,
    limit: number
  ): Promise<{
    records: StoredQuoteRecord[];
    totalCount: number;
    storage: 'database' | 'memory-fallback';
  }>;
  upsert(record: StoredQuoteRecord): Promise<'database' | 'memory-fallback'>;
  delete(symbol: string): Promise<'database' | 'memory-fallback'>;
}

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export const MAX_SYMBOLS_PER_REQUEST = 50;
export const MAX_CRON_BATCH_SIZE = 30;
const MAX_PENDING_UNLISTED_SYMBOLS = 100;
const UPSTREAM_TIMEOUT_MS = 6_000;
const DB_CIRCUIT_BREAKER_MS = 30_000;
const STALE_RETRY_HOURS = 6;
const SYMBOL_REGEX = /^[A-Z0-9][A-Z0-9.^=-]{0,15}$/;

export const DEFAULT_WATCHLIST_SYMBOLS: readonly string[] = [
  'BBCA.JK',
  'BBRI.JK',
  'BMRI.JK',
  'TLKM.JK',
  'ASII.JK',
  'AAPL',
  'MSFT',
  'KO',
  'SCHD',
];

interface BaselineSeed {
  priceNative: number;
  currency: 'IDR' | 'USD';
  dividendYieldPct: number;
}

const BASELINE_FALLBACK_QUOTES: Readonly<Record<string, BaselineSeed>> = {
  'BBCA.JK': { priceNative: 9_800, currency: 'IDR', dividendYieldPct: 2.85 },
  'BBRI.JK': { priceNative: 4_650, currency: 'IDR', dividendYieldPct: 6.8 },
  'BMRI.JK': { priceNative: 6_150, currency: 'IDR', dividendYieldPct: 5.7 },
  'BBNI.JK': { priceNative: 4_850, currency: 'IDR', dividendYieldPct: 5.8 },
  'TLKM.JK': { priceNative: 2_950, currency: 'IDR', dividendYieldPct: 5.9 },
  'ASII.JK': { priceNative: 4_950, currency: 'IDR', dividendYieldPct: 8.4 },
  'ADRO.JK': { priceNative: 3_650, currency: 'IDR', dividendYieldPct: 11.2 },
  'PTBA.JK': { priceNative: 2_750, currency: 'IDR', dividendYieldPct: 12.5 },
  'ITMG.JK': { priceNative: 25_500, currency: 'IDR', dividendYieldPct: 10.8 },
  'UNVR.JK': { priceNative: 1_900, currency: 'IDR', dividendYieldPct: 6.2 },
  'ICBP.JK': { priceNative: 11_400, currency: 'IDR', dividendYieldPct: 1.9 },
  AAPL: { priceNative: 225, currency: 'USD', dividendYieldPct: 0.45 },
  MSFT: { priceNative: 430, currency: 'USD', dividendYieldPct: 0.75 },
  NVDA: { priceNative: 138, currency: 'USD', dividendYieldPct: 0.03 },
  GOOGL: { priceNative: 182, currency: 'USD', dividendYieldPct: 0.44 },
  KO: { priceNative: 64, currency: 'USD', dividendYieldPct: 3.1 },
  PEP: { priceNative: 158, currency: 'USD', dividendYieldPct: 3.4 },
  JNJ: { priceNative: 152, currency: 'USD', dividendYieldPct: 3.25 },
  PG: { priceNative: 170, currency: 'USD', dividendYieldPct: 2.35 },
  SCHD: { priceNative: 28.5, currency: 'USD', dividendYieldPct: 3.55 },
  O: { priceNative: 56, currency: 'USD', dividendYieldPct: 5.65 },
  VOO: { priceNative: 540, currency: 'USD', dividendYieldPct: 1.28 },
};

function getMemoryStore(): Map<string, StoredQuoteRecord> {
  if (!globalForPrisma.__stockmintMemoryQuotes) {
    globalForPrisma.__stockmintMemoryQuotes = new Map();
  }
  return globalForPrisma.__stockmintMemoryQuotes;
}

function getPendingSet(): Set<string> {
  if (!globalForPrisma.__stockmintPendingSymbols) {
    globalForPrisma.__stockmintPendingSymbols = new Set();
  }
  return globalForPrisma.__stockmintPendingSymbols;
}

function getInFlightHydrateMap(): Map<string, Promise<StoredQuoteRecord>> {
  if (!globalForPrisma.__stockmintInFlightSymbolHydrate) {
    globalForPrisma.__stockmintInFlightSymbolHydrate = new Map();
  }
  return globalForPrisma.__stockmintInFlightSymbolHydrate;
}

export function getCacheTtlMs(): number {
  const raw = Number(process.env.QUOTE_CACHE_TTL_HOURS);
  const hours = Number.isFinite(raw) && raw > 0 ? Math.min(168, Math.max(1, raw)) : 24;
  return Math.round(hours * 60 * 60 * 1000);
}

export function getDefaultUsdToIdr(): number {
  const raw = Number(process.env.DEFAULT_USD_TO_IDR);
  return Number.isFinite(raw) && raw > 0 ? raw : 16_000;
}

export function parseAndValidateSymbols(
  input: string | readonly string[] | null | undefined
): { valid: string[]; invalid: string[] } {
  if (!input) {
    return { valid: [], invalid: [] };
  }

  const rawItems =
    typeof input === 'string'
      ? input.split(',')
      : input.flatMap((entry) => String(entry).split(','));

  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();

  for (const raw of rawItems) {
    const cleaned = raw.trim().toUpperCase();
    if (!cleaned) {
      continue;
    }
    if (seen.has(cleaned)) {
      continue;
    }
    seen.add(cleaned);

    if (!SYMBOL_REGEX.test(cleaned)) {
      invalid.push(cleaned.slice(0, 24));
      continue;
    }

    if (valid.length < MAX_SYMBOLS_PER_REQUEST) {
      valid.push(cleaned);
    }
  }

  return { valid, invalid };
}

export function toQuoteDTO(
  record: StoredQuoteRecord,
  overrideSource?: QuoteSource
): DailyQuoteDTO {
  return {
    symbol: record.symbol,
    priceNative: record.priceNative,
    currency: record.currency,
    priceIDR: record.priceIDR,
    dividendYieldPct: record.dividendYieldPct,
    fxRateToIDR: record.fxRateToIDR,
    source: overrideSource ?? record.source,
    fetchedAt: record.fetchedAt.toISOString(),
    nextRefreshAt: record.nextRefreshAt.toISOString(),
  };
}

export function createDefaultQuoteStore(): QuoteStoreAdapter {
  const memory = getMemoryStore();
  const isDbBackedOff = (): boolean =>
    (globalForPrisma.__stockmintDbBackoffUntilMs ?? 0) > Date.now();
  const tripDbBackoff = (): void => {
    globalForPrisma.__stockmintDbBackoffUntilMs =
      Date.now() + DB_CIRCUIT_BREAKER_MS;
  };
  const clearDbBackoff = (): void => {
    globalForPrisma.__stockmintDbBackoffUntilMs = 0;
  };

  return {
    async findMany(symbols) {
      if (symbols.length === 0) {
        return {
          records: [],
          storage: isDbBackedOff() ? 'memory-fallback' : 'database',
        };
      }

      if (!isDbBackedOff()) {
        try {
          const prisma = getPrismaClient();
          const rows = await prisma.dailyQuote.findMany({
            where: { symbol: { in: [...symbols] } },
          });
          clearDbBackoff();
          const records: StoredQuoteRecord[] = rows.map((row) => ({
            symbol: row.symbol,
            priceNative: row.priceNative,
            currency: row.currency,
            priceIDR: row.priceIDR,
            dividendYieldPct: row.dividendYieldPct,
            fxRateToIDR: row.fxRateToIDR,
            source: row.source as QuoteSource,
            fetchedAt: row.fetchedAt,
            nextRefreshAt: row.nextRefreshAt,
          }));
          for (const rec of records) {
            memory.set(rec.symbol, rec);
          }
          return { records, storage: 'database' };
        } catch {
          tripDbBackoff();
        }
      }

      const records: StoredQuoteRecord[] = [];
      for (const sym of symbols) {
        const cached = memory.get(sym);
        if (cached) {
          records.push(cached);
        }
      }
      return { records, storage: 'memory-fallback' };
    },

    async findDueForRefresh(now, force, limit) {
      if (!isDbBackedOff()) {
        try {
          const prisma = getPrismaClient();
          const [totalCount, rows] = await Promise.all([
            prisma.dailyQuote.count(),
            prisma.dailyQuote.findMany({
              where: force ? undefined : { nextRefreshAt: { lte: now } },
              orderBy: { nextRefreshAt: 'asc' },
              take: limit,
            }),
          ]);
          clearDbBackoff();
          const records: StoredQuoteRecord[] = rows.map((row) => ({
            symbol: row.symbol,
            priceNative: row.priceNative,
            currency: row.currency,
            priceIDR: row.priceIDR,
            dividendYieldPct: row.dividendYieldPct,
            fxRateToIDR: row.fxRateToIDR,
            source: row.source as QuoteSource,
            fetchedAt: row.fetchedAt,
            nextRefreshAt: row.nextRefreshAt,
          }));
          return { records, totalCount, storage: 'database' };
        } catch {
          tripDbBackoff();
        }
      }

      const all = Array.from(memory.values());
      const filtered = force
        ? all
        : all.filter((item) => item.nextRefreshAt.getTime() <= now.getTime());
      filtered.sort(
        (a, b) => a.nextRefreshAt.getTime() - b.nextRefreshAt.getTime()
      );
      return {
        records: filtered.slice(0, limit),
        totalCount: all.length,
        storage: 'memory-fallback',
      };
    },

    async upsert(record) {
      memory.set(record.symbol, record);

      if (!isDbBackedOff()) {
        try {
          const prisma = getPrismaClient();
          await prisma.dailyQuote.upsert({
            where: { symbol: record.symbol },
            create: {
              symbol: record.symbol,
              priceNative: record.priceNative,
              currency: record.currency,
              priceIDR: record.priceIDR,
              dividendYieldPct: record.dividendYieldPct,
              fxRateToIDR: record.fxRateToIDR,
              source: record.source as PrismaQuoteSource,
              fetchedAt: record.fetchedAt,
              nextRefreshAt: record.nextRefreshAt,
            },
            update: {
              priceNative: record.priceNative,
              currency: record.currency,
              priceIDR: record.priceIDR,
              dividendYieldPct: record.dividendYieldPct,
              fxRateToIDR: record.fxRateToIDR,
              source: record.source as PrismaQuoteSource,
              fetchedAt: record.fetchedAt,
              nextRefreshAt: record.nextRefreshAt,
            },
          });
          clearDbBackoff();
          return 'database';
        } catch {
          tripDbBackoff();
        }
      }

      return 'memory-fallback';
    },

    async delete(symbol) {
      memory.delete(symbol);
      getPendingSet().delete(symbol);

      if (!isDbBackedOff()) {
        try {
          const prisma = getPrismaClient();
          await prisma.dailyQuote.deleteMany({
            where: { symbol },
          });
          clearDbBackoff();
          return 'database';
        } catch {
          tripDbBackoff();
        }
      }

      return 'memory-fallback';
    },
  };
}

function enqueueSymbolForNextDailySync(symbol: string): void {
  const pending = getPendingSet();
  if (pending.size < MAX_PENDING_UNLISTED_SYMBOLS) {
    pending.add(symbol);
  }
}

function buildFallbackRecord(
  symbol: string,
  now: Date,
  usdToIdr: number
): StoredQuoteRecord {
  const baseline = BASELINE_FALLBACK_QUOTES[symbol];
  if (baseline) {
    const fxRateToIDR = baseline.currency === 'IDR' ? 1 : usdToIdr;
    return {
      symbol,
      priceNative: baseline.priceNative,
      currency: baseline.currency,
      priceIDR: baseline.priceNative * fxRateToIDR,
      dividendYieldPct: baseline.dividendYieldPct,
      fxRateToIDR,
      source: 'fallback',
      fetchedAt: now,
      // Mark immediately eligible for the next scheduled daily cron sync
      nextRefreshAt: now,
    };
  }

  const inferredCurrency = symbol.endsWith('.JK') ? 'IDR' : 'USD';
  const fxRateToIDR = inferredCurrency === 'IDR' ? 1 : usdToIdr;

  return {
    symbol,
    priceNative: 0,
    currency: inferredCurrency,
    priceIDR: 0,
    dividendYieldPct: 0,
    fxRateToIDR,
    source: 'fallback',
    fetchedAt: now,
    nextRefreshAt: now,
  };
}

export interface GetQuotesResult {
  quotes: Record<string, DailyQuoteDTO>;
  items: DailyQuoteDTO[];
  staleSymbols: string[];
  queuedForSync: string[];
  storage: 'database' | 'memory-fallback';
}

/**
 * DB-first 24h cached quote lookup for public `GET /api/quotes`.
 *
 * - Existing cached records (`live` / `cache` / cooled-down `fallback`) NEVER
 *   trigger upstream HTTP calls on public reads.
 * - Strictly missing (never-before-cached) symbols perform a single-flight,
 *   one-time initial live hydration and persist the result for 24h (or a 6h
 *   retry cooldown on failure) so users immediately see real market prices.
 */
export async function getQuotesForSymbols(
  symbols: readonly string[],
  options?: {
    store?: QuoteStoreAdapter;
    fetchFn?: FetchLike;
    now?: Date;
    hydrateMissing?: boolean;
  }
): Promise<GetQuotesResult> {
  const store = options?.store ?? createDefaultQuoteStore();
  const fetchFn = options?.fetchFn ?? fetch;
  const now = options?.now ?? new Date();
  const hydrateMissing = options?.hydrateMissing ?? true;
  const ttlMs = getCacheTtlMs();
  const retryMs = Math.min(ttlMs, STALE_RETRY_HOURS * 60 * 60 * 1000);
  const usdToIdr =
    globalForPrisma.__stockmintFxCache?.usdToIdr ?? getDefaultUsdToIdr();

  const { records, storage: initialStorage } = await store.findMany(symbols);
  let storageMode = initialStorage;
  const bySymbol = new Map<string, StoredQuoteRecord>();
  for (const rec of records) {
    bySymbol.set(rec.symbol, rec);
  }

  const missingSymbols = symbols.filter((sym) => !bySymbol.has(sym));

  // One-time single-flight initial hydration for symbols with no cached record yet
  if (hydrateMissing && missingSymbols.length > 0) {
    const inFlightMap = getInFlightHydrateMap();
    const fx = await resolveFxSnapshot({ fetchFn, nowMs: now.getTime() });

    await Promise.all(
      missingSymbols.slice(0, MAX_CRON_BATCH_SIZE).map(async (symbol) => {
        let task = inFlightMap.get(symbol);
        if (!task) {
          task = (async () => {
            const upstream = await fetchUpstreamQuote(symbol, fetchFn);
            let record: StoredQuoteRecord;

            if (upstream && upstream.priceNative > 0) {
              const fxRateToIDR = computeFxRateToIDR(upstream.currency, fx);
              record = {
                symbol,
                priceNative: upstream.priceNative,
                currency: upstream.currency,
                priceIDR: upstream.priceNative * fxRateToIDR,
                dividendYieldPct: Math.max(0, upstream.dividendYieldPct),
                fxRateToIDR,
                source: 'live',
                fetchedAt: now,
                nextRefreshAt: new Date(now.getTime() + ttlMs),
              };
            } else {
              const fb = buildFallbackRecord(symbol, now, fx.usdToIdr);
              record = {
                ...fb,
                nextRefreshAt: new Date(now.getTime() + retryMs),
              };
              enqueueSymbolForNextDailySync(symbol);
            }

            const writeStorage = await store.upsert(record);
            if (writeStorage === 'memory-fallback') {
              storageMode = 'memory-fallback';
            }
            return record;
          })().finally(() => {
            inFlightMap.delete(symbol);
          });
          inFlightMap.set(symbol, task);
        }

        const resolved = await task;
        bySymbol.set(symbol, resolved);
      })
    );
  }

  const quotes: Record<string, DailyQuoteDTO> = {};
  const items: DailyQuoteDTO[] = [];
  const staleSymbols: string[] = [];
  const queuedForSync: string[] = [];

  for (const symbol of symbols) {
    const existing = bySymbol.get(symbol);
    if (existing) {
      const isExpired = existing.nextRefreshAt.getTime() <= now.getTime();
      if (isExpired) {
        staleSymbols.push(symbol);
        enqueueSymbolForNextDailySync(symbol);
      }
      if (existing.source === 'fallback') {
        queuedForSync.push(symbol);
      }
      // Preserve 'fallback' if fallback; mark expired records as 'cache'
      const effectiveSource: QuoteSource =
        existing.source === 'fallback'
          ? 'fallback'
          : isExpired
            ? 'cache'
            : existing.source;
      const dto = toQuoteDTO(existing, effectiveSource);
      quotes[symbol] = dto;
      items.push(dto);
      continue;
    }

    // Missing from DB (when hydrateMissing is disabled or over batch cap)
    const fallback = buildFallbackRecord(symbol, now, usdToIdr);
    enqueueSymbolForNextDailySync(symbol);
    queuedForSync.push(symbol);

    const dto = toQuoteDTO(fallback, 'fallback');
    quotes[symbol] = dto;
    items.push(dto);
  }

  return {
    quotes,
    items,
    staleSymbols,
    queuedForSync,
    storage: storageMode,
  };
}

async function fetchJsonWithTimeout(
  url: string,
  fetchFn: FetchLike,
  headers?: Record<string, string>
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const response = await fetchFn(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'StockMint3D/1.0',
        ...headers,
      },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      return null;
    }
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

/**
 * Resolves FX conversion table (cached for TTL duration) with upstream fallback chain.
 */
export async function resolveFxSnapshot(options?: {
  fetchFn?: FetchLike;
  nowMs?: number;
  force?: boolean;
}): Promise<FxSnapshot> {
  const fetchFn = options?.fetchFn ?? fetch;
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = getCacheTtlMs();

  const cached = globalForPrisma.__stockmintFxCache;
  if (!options?.force && cached && cached.expiresAtMs > nowMs) {
    return cached;
  }

  const urls: string[] = [];
  const apiKey = process.env.EXCHANGERATE_API_KEY?.trim();
  if (apiKey) {
    urls.push(`https://v6.exchangerate-api.com/v6/${encodeURIComponent(apiKey)}/latest/USD`);
  }
  urls.push('https://open.er-api.com/v6/latest/USD');

  for (const url of urls) {
    const payload = await fetchJsonWithTimeout(url, fetchFn);
    if (!isRecord(payload)) {
      continue;
    }
    const rawRates = isRecord(payload.conversion_rates)
      ? payload.conversion_rates
      : isRecord(payload.rates)
        ? payload.rates
        : null;

    if (!rawRates) {
      continue;
    }

    const idrRate = Number(rawRates.IDR);
    if (!Number.isFinite(idrRate) || idrRate <= 0) {
      continue;
    }

    const ratesFromUsd: Record<string, number> = { USD: 1, IDR: idrRate };
    for (const [code, value] of Object.entries(rawRates)) {
      const num = Number(value);
      if (Number.isFinite(num) && num > 0) {
        ratesFromUsd[code.toUpperCase()] = num;
      }
    }

    const snapshot: FxSnapshot = {
      ratesFromUsd,
      usdToIdr: idrRate,
      fetchedAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
      source: 'live',
    };
    globalForPrisma.__stockmintFxCache = snapshot;
    return snapshot;
  }

  const fallbackIdr = getDefaultUsdToIdr();
  const fallbackSnapshot: FxSnapshot = {
    ratesFromUsd: { USD: 1, IDR: fallbackIdr },
    usdToIdr: fallbackIdr,
    fetchedAtMs: nowMs,
    expiresAtMs: nowMs + Math.min(ttlMs, STALE_RETRY_HOURS * 60 * 60 * 1000),
    source: 'fallback',
  };
  globalForPrisma.__stockmintFxCache = fallbackSnapshot;
  return fallbackSnapshot;
}

export function computeFxRateToIDR(currency: string, fx: FxSnapshot): number {
  const upper = currency.trim().toUpperCase();
  if (upper === 'IDR') {
    return 1;
  }
  if (upper === 'USD') {
    return fx.usdToIdr;
  }
  const perUsd = fx.ratesFromUsd[upper];
  if (typeof perUsd === 'number' && Number.isFinite(perUsd) && perUsd > 0) {
    return fx.usdToIdr / perUsd;
  }
  return fx.usdToIdr;
}

interface UpstreamQuotePayload {
  priceNative: number;
  currency: string;
  dividendYieldPct: number;
}

async function fetchFromFinnhub(
  symbol: string,
  apiKey: string,
  fetchFn: FetchLike
): Promise<UpstreamQuotePayload | null> {
  // Finnhub free tier covers US symbols without exchange suffixes
  if (symbol.includes('.')) {
    return null;
  }

  const tokenParam = `token=${encodeURIComponent(apiKey)}`;
  const [quoteData, metricData] = await Promise.all([
    fetchJsonWithTimeout(
      `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&${tokenParam}`,
      fetchFn
    ),
    fetchJsonWithTimeout(
      `https://finnhub.io/api/v1/stock/metric?symbol=${encodeURIComponent(symbol)}&metric=all&${tokenParam}`,
      fetchFn
    ),
  ]);

  if (!isRecord(quoteData)) {
    return null;
  }

  const currentPrice = Number(quoteData.c);
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
    return null;
  }

  let dividendYieldPct = 0;
  if (isRecord(metricData) && isRecord(metricData.metric)) {
    const rawYield = Number(
      metricData.metric.dividendYieldIndicatedAnnual ??
        metricData.metric.currentDividendYieldTTM ??
        0
    );
    if (Number.isFinite(rawYield) && rawYield >= 0) {
      dividendYieldPct = rawYield;
    }
  }

  return {
    priceNative: currentPrice,
    currency: 'USD',
    dividendYieldPct,
  };
}

async function fetchFromAlphaVantage(
  symbol: string,
  apiKey: string,
  fetchFn: FetchLike
): Promise<UpstreamQuotePayload | null> {
  const keyParam = `apikey=${encodeURIComponent(apiKey)}`;
  const quotePayload = await fetchJsonWithTimeout(
    `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(symbol)}&${keyParam}`,
    fetchFn
  );

  if (!isRecord(quotePayload) || !isRecord(quotePayload['Global Quote'])) {
    return null;
  }

  const price = Number(quotePayload['Global Quote']['05. price']);
  if (!Number.isFinite(price) || price <= 0) {
    return null;
  }

  let currency = symbol.endsWith('.JK') ? 'IDR' : 'USD';
  let dividendYieldPct = 0;

  if (!symbol.includes('.')) {
    const overview = await fetchJsonWithTimeout(
      `https://www.alphavantage.co/query?function=OVERVIEW&symbol=${encodeURIComponent(symbol)}&${keyParam}`,
      fetchFn
    );
    if (isRecord(overview)) {
      if (typeof overview.Currency === 'string' && overview.Currency.trim()) {
        currency = overview.Currency.trim().toUpperCase();
      }
      const dy = Number(overview.DividendYield);
      if (Number.isFinite(dy) && dy >= 0) {
        // Alpha Vantage OVERVIEW returns DividendYield as a decimal fraction (e.g. 0.031)
        dividendYieldPct = dy * 100;
      }
    }
  }

  return {
    priceNative: price,
    currency,
    dividendYieldPct,
  };
}

async function fetchFromYahooChart(
  symbol: string,
  fetchFn: FetchLike
): Promise<UpstreamQuotePayload | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?range=1y&interval=1d&events=div`;

  const payload = await fetchJsonWithTimeout(url, fetchFn);
  if (!isRecord(payload) || !isRecord(payload.chart)) {
    return null;
  }

  const results = payload.chart.result;
  if (!Array.isArray(results) || results.length === 0 || !isRecord(results[0])) {
    return null;
  }

  const first = results[0];
  const meta = isRecord(first.meta) ? first.meta : null;
  if (!meta) {
    return null;
  }

  const price = Number(meta.regularMarketPrice ?? meta.previousClose);
  if (!Number.isFinite(price) || price <= 0) {
    return null;
  }

  const currency =
    typeof meta.currency === 'string' && meta.currency.trim()
      ? meta.currency.trim().toUpperCase()
      : symbol.endsWith('.JK')
        ? 'IDR'
        : 'USD';

  let trailingDividends = 0;
  if (isRecord(first.events) && isRecord(first.events.dividends)) {
    for (const divEntry of Object.values(first.events.dividends)) {
      if (isRecord(divEntry)) {
        const amount = Number(divEntry.amount);
        if (Number.isFinite(amount) && amount > 0) {
          trailingDividends += amount;
        }
      }
    }
  }

  const dividendYieldPct =
    trailingDividends > 0 ? (trailingDividends / price) * 100 : 0;

  return {
    priceNative: price,
    currency,
    dividendYieldPct,
  };
}

async function fetchUpstreamQuote(
  symbol: string,
  fetchFn: FetchLike
): Promise<UpstreamQuotePayload | null> {
  const finnhubKey = process.env.FINNHUB_API_KEY?.trim();
  if (finnhubKey) {
    const finnhubResult = await fetchFromFinnhub(symbol, finnhubKey, fetchFn);
    if (finnhubResult) {
      return finnhubResult;
    }
  }

  const alphaKey = process.env.ALPHA_VANTAGE_API_KEY?.trim();
  if (alphaKey) {
    const alphaResult = await fetchFromAlphaVantage(symbol, alphaKey, fetchFn);
    if (alphaResult) {
      return alphaResult;
    }
  }

  return fetchFromYahooChart(symbol, fetchFn);
}

export interface CronRefreshSummary {
  refreshed: DailyQuoteDTO[];
  skippedFresh: string[];
  fallbackUsed: string[];
  fxRateUsdToIdr: number;
  fxSource: 'live' | 'fallback';
  storage: 'database' | 'memory-fallback';
  processedAt: string;
}

/**
 * Batch refreshes DailyQuote records for `/api/cron/daily-quotes`.
 * Enforces a single-flight concurrency lock and 24h TTL guard unless `force` is set.
 */
export async function refreshDailyQuotes(options?: {
  symbols?: readonly string[];
  force?: boolean;
  store?: QuoteStoreAdapter;
  fetchFn?: FetchLike;
  now?: Date;
}): Promise<CronRefreshSummary> {
  const isDefaultRuntime = !options?.store && !options?.fetchFn && !options?.now;
  if (isDefaultRuntime && globalForPrisma.__stockmintInFlightRefresh) {
    return globalForPrisma.__stockmintInFlightRefresh;
  }

  const run = async (): Promise<CronRefreshSummary> => {
    const store = options?.store ?? createDefaultQuoteStore();
    const fetchFn = options?.fetchFn ?? fetch;
    const now = options?.now ?? new Date();
    const force = Boolean(options?.force);
    const ttlMs = getCacheTtlMs();

    const explicitSymbols =
      options?.symbols && options.symbols.length > 0
        ? parseAndValidateSymbols(options.symbols).valid
        : [];

    const candidateSet = new Set<string>();
    let storageMode: 'database' | 'memory-fallback' = 'database';
    const pending = getPendingSet();

    if (explicitSymbols.length > 0) {
      for (const sym of explicitSymbols) {
        candidateSet.add(sym);
      }
    } else {
      const dueResult = await store.findDueForRefresh(
        now,
        force,
        MAX_CRON_BATCH_SIZE
      );
      storageMode = dueResult.storage;

      for (const rec of dueResult.records) {
        if (candidateSet.size >= MAX_CRON_BATCH_SIZE) {
          break;
        }
        candidateSet.add(rec.symbol);
      }

      for (const sym of pending) {
        if (candidateSet.size >= MAX_CRON_BATCH_SIZE) {
          break;
        }
        candidateSet.add(sym);
      }

      if (candidateSet.size === 0 && dueResult.totalCount === 0) {
        for (const sym of DEFAULT_WATCHLIST_SYMBOLS) {
          candidateSet.add(sym);
        }
      }
    }

    const targetSymbols = Array.from(candidateSet).slice(0, MAX_CRON_BATCH_SIZE);
    const existingLookup = await store.findMany(targetSymbols);
    if (existingLookup.storage === 'memory-fallback') {
      storageMode = 'memory-fallback';
    }
    const existingBySymbol = new Map<string, StoredQuoteRecord>();
    for (const rec of existingLookup.records) {
      existingBySymbol.set(rec.symbol, rec);
    }

    const fx = await resolveFxSnapshot({
      fetchFn,
      nowMs: now.getTime(),
      force,
    });

    const refreshed: DailyQuoteDTO[] = [];
    const skippedFresh: string[] = [];
    const fallbackUsed: string[] = [];

    for (const symbol of targetSymbols) {
      const existing = existingBySymbol.get(symbol);
      if (
        !force &&
        existing &&
        existing.source === 'live' &&
        existing.nextRefreshAt.getTime() > now.getTime()
      ) {
        skippedFresh.push(symbol);
        pending.delete(symbol);
        continue;
      }

      const upstream = await fetchUpstreamQuote(symbol, fetchFn);
      let nextRecord: StoredQuoteRecord;

      if (upstream && upstream.priceNative > 0) {
        const fxRateToIDR = computeFxRateToIDR(upstream.currency, fx);
        // Preserve baseline yield only if upstream omits dividend data (0%) and baseline knows it?
        // Per PLAN.md Edge Cases: "Free API missing yield -> 0% or manualYieldPct with badge."
        const dividendYieldPct = Math.max(0, upstream.dividendYieldPct);

        nextRecord = {
          symbol,
          priceNative: upstream.priceNative,
          currency: upstream.currency,
          priceIDR: upstream.priceNative * fxRateToIDR,
          dividendYieldPct,
          fxRateToIDR,
          source: 'live',
          fetchedAt: now,
          nextRefreshAt: new Date(now.getTime() + ttlMs),
        };
      } else if (existing && existing.priceIDR > 0) {
        // Carry forward last known valid quote with 'cache' source and shorter retry TTL
        const retryMs = Math.min(ttlMs, STALE_RETRY_HOURS * 60 * 60 * 1000);
        nextRecord = {
          ...existing,
          source: existing.source === 'fallback' ? 'fallback' : 'cache',
          nextRefreshAt: new Date(now.getTime() + retryMs),
        };
        fallbackUsed.push(symbol);
      } else {
        const retryMs = Math.min(ttlMs, STALE_RETRY_HOURS * 60 * 60 * 1000);
        const fb = buildFallbackRecord(symbol, now, fx.usdToIdr);
        nextRecord = {
          ...fb,
          nextRefreshAt: new Date(now.getTime() + retryMs),
        };
        fallbackUsed.push(symbol);
      }

      const writeStorage = await store.upsert(nextRecord);
      if (writeStorage === 'memory-fallback') {
        storageMode = 'memory-fallback';
      }
      pending.delete(symbol);
      refreshed.push(toQuoteDTO(nextRecord));
    }

    return {
      refreshed,
      skippedFresh,
      fallbackUsed,
      fxRateUsdToIdr: fx.usdToIdr,
      fxSource: fx.source,
      storage: storageMode,
      processedAt: now.toISOString(),
    };
  };

  if (!isDefaultRuntime) {
    return run();
  }

  const promise = run().finally(() => {
    globalForPrisma.__stockmintInFlightRefresh = null;
  });
  globalForPrisma.__stockmintInFlightRefresh = promise;
  return promise;
}

/**
 * Returns the catalog of tickers available from the daily quote cache
 * (DB/memory records merged with baseline symbols), zero upstream calls on
 * already-cached records.
 */
export async function listCatalogQuotes(options?: {
  store?: QuoteStoreAdapter;
  now?: Date;
}): Promise<{
  items: DailyQuoteDTO[];
  storage: 'database' | 'memory-fallback';
}> {
  const store = options?.store ?? createDefaultQuoteStore();
  const now = options?.now ?? new Date();
  const usdToIdr =
    globalForPrisma.__stockmintFxCache?.usdToIdr ?? getDefaultUsdToIdr();

  const knownSymbols = Array.from(
    new Set([
      ...DEFAULT_WATCHLIST_SYMBOLS,
      ...Object.keys(BASELINE_FALLBACK_QUOTES),
    ])
  );

  // Pull both stored records from DB/memory and baseline symbol seeds
  const [dueAll, baselineLookup] = await Promise.all([
    store.findDueForRefresh(now, true, MAX_PENDING_UNLISTED_SYMBOLS),
    store.findMany(knownSymbols),
  ]);

  const bySymbol = new Map<string, StoredQuoteRecord>();
  for (const rec of baselineLookup.records) {
    bySymbol.set(rec.symbol, rec);
  }
  for (const rec of dueAll.records) {
    bySymbol.set(rec.symbol, rec);
  }

  for (const symbol of knownSymbols) {
    if (!bySymbol.has(symbol)) {
      bySymbol.set(symbol, buildFallbackRecord(symbol, now, usdToIdr));
    }
  }

  const items = Array.from(bySymbol.values())
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
    .map((rec) => toQuoteDTO(rec));

  const storage: 'database' | 'memory-fallback' =
    dueAll.storage === 'memory-fallback' ||
    baselineLookup.storage === 'memory-fallback'
      ? 'memory-fallback'
      : 'database';

  return { items, storage };
}

/**
 * Deletes a single ticker from the shared DailyQuote cache (DB + memory + queue).
 */
export async function deleteQuoteSymbol(
  symbol: string,
  options?: { store?: QuoteStoreAdapter }
): Promise<{ symbol: string; storage: 'database' | 'memory-fallback' }> {
  const normalized = symbol.trim().toUpperCase();
  const store = options?.store ?? createDefaultQuoteStore();
  const storage = await store.delete(normalized);
  return { symbol: normalized, storage };
}

export interface TickerSearchResult {
  symbol: string;
  name: string;
  exchange: string;
  market: 'IDX' | 'US' | 'GLOBAL';
  quoteType: string;
}

/**
 * Live ticker search across ALL IDX, US, and Global stocks/ETFs.
 * Uses Yahoo Finance's public search API with a short timeout and filters to EQUITY / ETF.
 */
export async function searchAllTickers(
  query: string,
  options?: { fetchFn?: FetchLike; limit?: number }
): Promise<TickerSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 1) {
    return [];
  }

  const fetchFn = options?.fetchFn ?? fetch;
  const limit = Math.min(20, Math.max(1, options?.limit ?? 12));
  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
    trimmed
  )}&quotesCount=${limit}&newsCount=0&enableFuzzyQuery=false`;

  const payload = await fetchJsonWithTimeout(url, fetchFn);
  if (!isRecord(payload) || !Array.isArray(payload.quotes)) {
    return [];
  }

  const seen = new Set<string>();
  const results: TickerSearchResult[] = [];

  for (const raw of payload.quotes) {
    if (!isRecord(raw)) {
      continue;
    }
    const symbol = typeof raw.symbol === 'string' ? raw.symbol.trim().toUpperCase() : '';
    const quoteType = typeof raw.quoteType === 'string' ? raw.quoteType.toUpperCase() : '';
    if (!symbol || !SYMBOL_REGEX.test(symbol) || seen.has(symbol)) {
      continue;
    }
    if (quoteType && quoteType !== 'EQUITY' && quoteType !== 'ETF') {
      continue;
    }

    seen.add(symbol);
    const exchange =
      typeof raw.exchDisp === 'string'
        ? raw.exchDisp
        : typeof raw.exchange === 'string'
          ? raw.exchange
          : '';
    const name =
      typeof raw.shortname === 'string' && raw.shortname.trim()
        ? raw.shortname.trim()
        : typeof raw.longname === 'string' && raw.longname.trim()
          ? raw.longname.trim()
          : symbol;

    const market: 'IDX' | 'US' | 'GLOBAL' = symbol.endsWith('.JK')
      ? 'IDX'
      : exchange.toUpperCase().includes('NASDAQ') ||
          exchange.toUpperCase().includes('NYSE') ||
          exchange.toUpperCase().includes('ARCA') ||
          !symbol.includes('.')
        ? 'US'
        : 'GLOBAL';

    results.push({ symbol, name, exchange, market, quoteType: quoteType || 'EQUITY' });
  }

  return results;
}
