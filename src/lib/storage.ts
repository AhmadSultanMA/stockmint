import {
  DEFAULT_SHARES_PER_LOT,
  FLOOR_BOUNDS_HALF_EXTENT,
  type DailyQuoteDTO,
  type Holding,
  type Job,
  type LocalStorageState,
  type Market,
  type Position3D,
  type QuoteSource,
  type SalaryBasis,
  type ThemeMode,
} from './types';
import {
  calculateWeightedAvgBuyPrice,
  normalizeTicker,
  resolveShares,
} from './yield-math';

export const STORAGE_KEY = 'stockmint3d:state:v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface NewHoldingInput {
  ticker: string;
  market: Market;
  lots: number;
  sharesPerLot?: number;
  avgBuyPriceIDR?: number;
  position3D?: Position3D;
}

export interface UpdateHoldingInput {
  ticker?: string;
  market?: Market;
  lots?: number;
  sharesPerLot?: number;
  avgBuyPriceIDR?: number;
  position3D?: Position3D | null;
}

export interface NewJobInput {
  title: string;
  minSalaryIDR: number;
  maxSalaryIDR: number;
  position3D?: Position3D;
}

export interface UpdateJobInput {
  title?: string;
  minSalaryIDR?: number;
  maxSalaryIDR?: number;
  position3D?: Position3D | null;
}

const VALID_MARKETS = new Set<Market>(['IDX', 'US', 'GLOBAL']);
const VALID_SOURCES = new Set<QuoteSource>(['live', 'cache', 'fallback']);
const VALID_SALARY_BASES = new Set<SalaryBasis>(['min', 'mid', 'max']);

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `h_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyState(): LocalStorageState {
  return {
    holdings: [],
    jobs: [],
    salaryBasis: 'mid',
    quotesCache: {},
    lastSyncedAt: null,
    theme: 'dark',
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeOptionalNonNegative(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return undefined;
}

export function clampFloorCoord(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const clamped = Math.min(
    FLOOR_BOUNDS_HALF_EXTENT,
    Math.max(-FLOOR_BOUNDS_HALF_EXTENT, value)
  );
  return Math.round(clamped * 1000) / 1000;
}

export function sanitizePosition3D(raw: unknown): Position3D | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  if (
    typeof raw.x !== 'number' ||
    !Number.isFinite(raw.x) ||
    typeof raw.z !== 'number' ||
    !Number.isFinite(raw.z)
  ) {
    return undefined;
  }
  return {
    x: clampFloorCoord(raw.x),
    z: clampFloorCoord(raw.z),
  };
}

function sanitizeHolding(raw: unknown): Holding | null {
  if (!isRecord(raw)) {
    return null;
  }

  const rawMarket = raw.market;
  const market: Market =
    typeof rawMarket === 'string' && VALID_MARKETS.has(rawMarket as Market)
      ? (rawMarket as Market)
      : 'IDX';

  if (typeof raw.ticker !== 'string' || !raw.ticker.trim()) {
    return null;
  }
  const ticker = normalizeTicker(raw.ticker, market);

  const lots =
    typeof raw.lots === 'number' && Number.isFinite(raw.lots) && raw.lots >= 0
      ? raw.lots
      : null;
  if (lots === null) {
    return null;
  }

  const sharesPerLot =
    typeof raw.sharesPerLot === 'number' &&
    Number.isFinite(raw.sharesPerLot) &&
    raw.sharesPerLot > 0
      ? raw.sharesPerLot
      : DEFAULT_SHARES_PER_LOT[market];

  const id =
    typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateId();
  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt.trim()
      ? raw.createdAt
      : new Date().toISOString();

  const avgBuyPriceIDR = sanitizeOptionalNonNegative(raw.avgBuyPriceIDR);
  const position3D = sanitizePosition3D(raw.position3D);

  const holding: Holding = {
    id,
    ticker,
    market,
    lots,
    sharesPerLot,
    createdAt,
  };

  if (avgBuyPriceIDR !== undefined) {
    holding.avgBuyPriceIDR = avgBuyPriceIDR;
  }
  if (position3D !== undefined) {
    holding.position3D = position3D;
  }

  return holding;
}

function sanitizeJob(raw: unknown): Job | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    return null;
  }
  const title = raw.title.trim().slice(0, 80);

  let minSalaryIDR: number | null = null;
  let maxSalaryIDR: number | null = null;

  if (
    typeof raw.minSalaryIDR === 'number' &&
    Number.isFinite(raw.minSalaryIDR) &&
    raw.minSalaryIDR >= 0 &&
    typeof raw.maxSalaryIDR === 'number' &&
    Number.isFinite(raw.maxSalaryIDR) &&
    raw.maxSalaryIDR >= 0
  ) {
    minSalaryIDR = Math.min(raw.minSalaryIDR, raw.maxSalaryIDR);
    maxSalaryIDR = Math.max(raw.minSalaryIDR, raw.maxSalaryIDR);
  } else if (
    typeof raw.monthlySalaryIDR === 'number' &&
    Number.isFinite(raw.monthlySalaryIDR) &&
    raw.monthlySalaryIDR >= 0
  ) {
    minSalaryIDR = raw.monthlySalaryIDR;
    maxSalaryIDR = raw.monthlySalaryIDR;
  }

  if (minSalaryIDR === null || maxSalaryIDR === null) {
    return null;
  }

  const id =
    typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateId();
  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt.trim()
      ? raw.createdAt
      : new Date().toISOString();
  const position3D = sanitizePosition3D(raw.position3D);

  const job: Job = {
    id,
    title,
    minSalaryIDR,
    maxSalaryIDR,
    createdAt,
  };
  if (position3D !== undefined) {
    job.position3D = position3D;
  }
  return job;
}

function sanitizeQuote(raw: unknown): DailyQuoteDTO | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.symbol !== 'string' ||
    !raw.symbol.trim() ||
    typeof raw.currency !== 'string' ||
    typeof raw.priceNative !== 'number' ||
    !Number.isFinite(raw.priceNative) ||
    typeof raw.priceIDR !== 'number' ||
    !Number.isFinite(raw.priceIDR) ||
    typeof raw.dividendYieldPct !== 'number' ||
    !Number.isFinite(raw.dividendYieldPct) ||
    typeof raw.fxRateToIDR !== 'number' ||
    !Number.isFinite(raw.fxRateToIDR) ||
    typeof raw.fetchedAt !== 'string' ||
    typeof raw.nextRefreshAt !== 'string'
  ) {
    return null;
  }

  const source: QuoteSource =
    typeof raw.source === 'string' && VALID_SOURCES.has(raw.source as QuoteSource)
      ? (raw.source as QuoteSource)
      : 'cache';

  return {
    symbol: raw.symbol.trim().toUpperCase(),
    priceNative: raw.priceNative,
    currency: raw.currency.trim().toUpperCase(),
    priceIDR: raw.priceIDR,
    dividendYieldPct: Math.max(0, raw.dividendYieldPct),
    fxRateToIDR: raw.fxRateToIDR,
    source,
    fetchedAt: raw.fetchedAt,
    nextRefreshAt: raw.nextRefreshAt,
  };
}

/**
 * Loads persisted localStorage state. Never throws on missing or corrupted data.
 */
export function loadState(storage?: StorageLike): LocalStorageState {
  const store = storage ?? getDefaultStorage();
  if (!store) {
    return createEmptyState();
  }

  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) {
      return createEmptyState();
    }

    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return createEmptyState();
    }

    const holdings: Holding[] = [];
    if (Array.isArray(parsed.holdings)) {
      for (const item of parsed.holdings) {
        const sanitized = sanitizeHolding(item);
        if (sanitized) {
          holdings.push(sanitized);
        }
      }
    }

    const jobs: Job[] = [];
    if (Array.isArray(parsed.jobs)) {
      for (const item of parsed.jobs) {
        const sanitized = sanitizeJob(item);
        if (sanitized) {
          jobs.push(sanitized);
        }
      }
    }

    const quotesCache: Record<string, DailyQuoteDTO> = {};
    if (isRecord(parsed.quotesCache)) {
      for (const [key, value] of Object.entries(parsed.quotesCache)) {
        const sanitized = sanitizeQuote(value);
        if (sanitized) {
          quotesCache[key.trim().toUpperCase()] = sanitized;
        }
      }
    }

    const lastSyncedAt =
      typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null;
    const theme: ThemeMode = parsed.theme === 'light' ? 'light' : 'dark';
    const salaryBasis: SalaryBasis =
      typeof parsed.salaryBasis === 'string' &&
      VALID_SALARY_BASES.has(parsed.salaryBasis as SalaryBasis)
        ? (parsed.salaryBasis as SalaryBasis)
        : 'mid';

    return {
      holdings,
      jobs,
      salaryBasis,
      quotesCache,
      lastSyncedAt,
      theme,
    };
  } catch {
    return createEmptyState();
  }
}

/**
 * Persists state to localStorage. Returns `false` if storage is unavailable or write fails.
 */
export function saveState(
  state: LocalStorageState,
  storage?: StorageLike
): boolean {
  const store = storage ?? getDefaultStorage();
  if (!store) {
    return false;
  }

  try {
    store.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function addHolding(
  input: NewHoldingInput,
  storage?: StorageLike
): { state: LocalStorageState; holding: Holding } {
  const current = loadState(storage);
  const ticker = normalizeTicker(input.ticker, input.market);
  if (!ticker) {
    throw new Error('Ticker is required');
  }

  const sharesPerLot =
    typeof input.sharesPerLot === 'number' &&
    Number.isFinite(input.sharesPerLot) &&
    input.sharesPerLot > 0
      ? input.sharesPerLot
      : DEFAULT_SHARES_PER_LOT[input.market];

  const lots =
    Number.isFinite(input.lots) && input.lots >= 0 ? input.lots : 0;

  const holding: Holding = {
    id: generateId(),
    ticker,
    market: input.market,
    lots,
    sharesPerLot,
    createdAt: new Date().toISOString(),
  };

  const avgBuyPriceIDR = sanitizeOptionalNonNegative(input.avgBuyPriceIDR);
  const position3D = sanitizePosition3D(input.position3D);
  if (avgBuyPriceIDR !== undefined) {
    holding.avgBuyPriceIDR = avgBuyPriceIDR;
  }
  if (position3D !== undefined) {
    holding.position3D = position3D;
  }

  const nextState: LocalStorageState = {
    ...current,
    holdings: [...current.holdings, holding],
  };

  saveState(nextState, storage);
  return { state: nextState, holding };
}

export function updateHolding(
  id: string,
  patch: UpdateHoldingInput,
  storage?: StorageLike
): LocalStorageState {
  const current = loadState(storage);
  const nextHoldings = current.holdings.map((existing) => {
    if (existing.id !== id) {
      return existing;
    }

    const market = patch.market ?? existing.market;
    const ticker =
      patch.ticker !== undefined
        ? normalizeTicker(patch.ticker, market) || existing.ticker
        : existing.ticker;

    const lots =
      patch.lots !== undefined && Number.isFinite(patch.lots) && patch.lots >= 0
        ? patch.lots
        : existing.lots;

    const sharesPerLot =
      patch.sharesPerLot !== undefined &&
      Number.isFinite(patch.sharesPerLot) &&
      patch.sharesPerLot > 0
        ? patch.sharesPerLot
        : patch.market !== undefined && patch.market !== existing.market
          ? DEFAULT_SHARES_PER_LOT[market]
          : existing.sharesPerLot;

    const updated: Holding = {
      ...existing,
      ticker,
      market,
      lots,
      sharesPerLot,
    };

    if (patch.avgBuyPriceIDR !== undefined) {
      const sanitizedAvg = sanitizeOptionalNonNegative(patch.avgBuyPriceIDR);
      if (sanitizedAvg !== undefined) {
        updated.avgBuyPriceIDR = sanitizedAvg;
      }
    }

    if (patch.position3D === null) {
      delete updated.position3D;
    } else if (patch.position3D !== undefined) {
      const sanitizedPos = sanitizePosition3D(patch.position3D);
      if (sanitizedPos !== undefined) {
        updated.position3D = sanitizedPos;
      }
    }

    return updated;
  });

  const nextState: LocalStorageState = {
    ...current,
    holdings: nextHoldings,
  };
  saveState(nextState, storage);
  return nextState;
}

/**
 * Adds shares/lots to a specific holding (`id` strictly isolated) and recalculates
 * its weighted average buy price in IDR per share.
 */
export function addSharesToHolding(
  id: string,
  addedLots: number,
  buyPriceIDR: number,
  storage?: StorageLike
): LocalStorageState {
  if (
    !Number.isFinite(addedLots) ||
    addedLots <= 0 ||
    !Number.isFinite(buyPriceIDR) ||
    buyPriceIDR < 0
  ) {
    return loadState(storage);
  }

  const current = loadState(storage);
  const nextHoldings = current.holdings.map((existing) => {
    if (existing.id !== id) {
      return existing;
    }

    const oldShares = resolveShares(existing);
    const addedShares = addedLots * existing.sharesPerLot;
    const normalized = normalizeTicker(existing.ticker, existing.market);
    const cachedPrice =
      current.quotesCache[existing.ticker]?.priceIDR ??
      current.quotesCache[normalized]?.priceIDR;
    const oldAvg =
      typeof existing.avgBuyPriceIDR === 'number' &&
      Number.isFinite(existing.avgBuyPriceIDR) &&
      existing.avgBuyPriceIDR >= 0
        ? existing.avgBuyPriceIDR
        : typeof cachedPrice === 'number' &&
            Number.isFinite(cachedPrice) &&
            cachedPrice >= 0
          ? cachedPrice
          : buyPriceIDR;

    const nextAvgBuyPriceIDR = calculateWeightedAvgBuyPrice(
      oldShares,
      oldAvg,
      addedShares,
      buyPriceIDR
    );
    const nextLots =
      Math.round((existing.lots + addedLots) * 10000) / 10000;

    return {
      ...existing,
      lots: nextLots,
      avgBuyPriceIDR: nextAvgBuyPriceIDR,
    };
  });

  const nextState: LocalStorageState = {
    ...current,
    holdings: nextHoldings,
  };
  saveState(nextState, storage);
  return nextState;
}

export function updateHoldingPosition(
  id: string,
  position3D: Position3D | null,
  storage?: StorageLike
): LocalStorageState {
  return updateHolding(id, { position3D }, storage);
}

export function deleteHolding(
  id: string,
  storage?: StorageLike
): LocalStorageState {
  const current = loadState(storage);
  const nextState: LocalStorageState = {
    ...current,
    holdings: current.holdings.filter((item) => item.id !== id),
  };
  saveState(nextState, storage);
  return nextState;
}

export function setThemePreference(
  theme: ThemeMode,
  storage?: StorageLike
): LocalStorageState {
  const current = loadState(storage);
  const nextState: LocalStorageState = {
    ...current,
    theme,
  };
  saveState(nextState, storage);
  return nextState;
}

export function setSalaryBasisPreference(
  salaryBasis: SalaryBasis,
  storage?: StorageLike
): LocalStorageState {
  const current = loadState(storage);
  const nextState: LocalStorageState = {
    ...current,
    salaryBasis: VALID_SALARY_BASES.has(salaryBasis) ? salaryBasis : 'mid',
  };
  saveState(nextState, storage);
  return nextState;
}

export function addJob(
  input: NewJobInput,
  storage?: StorageLike
): { state: LocalStorageState; job: Job } {
  const current = loadState(storage);
  const title = input.title.trim().slice(0, 80);
  if (!title) {
    throw new Error('Job title is required');
  }

  const rawMin =
    Number.isFinite(input.minSalaryIDR) && input.minSalaryIDR >= 0
      ? input.minSalaryIDR
      : 0;
  const rawMax =
    Number.isFinite(input.maxSalaryIDR) && input.maxSalaryIDR >= 0
      ? input.maxSalaryIDR
      : rawMin;

  const job: Job = {
    id: generateId(),
    title,
    minSalaryIDR: Math.min(rawMin, rawMax),
    maxSalaryIDR: Math.max(rawMin, rawMax),
    createdAt: new Date().toISOString(),
  };

  const position3D = sanitizePosition3D(input.position3D);
  if (position3D !== undefined) {
    job.position3D = position3D;
  }

  const nextState: LocalStorageState = {
    ...current,
    jobs: [...current.jobs, job],
  };
  saveState(nextState, storage);
  return { state: nextState, job };
}

export function updateJob(
  id: string,
  patch: UpdateJobInput,
  storage?: StorageLike
): LocalStorageState {
  const current = loadState(storage);
  const nextJobs = current.jobs.map((existing) => {
    if (existing.id !== id) {
      return existing;
    }

    const title =
      patch.title !== undefined
        ? patch.title.trim().slice(0, 80) || existing.title
        : existing.title;

    const rawMin =
      patch.minSalaryIDR !== undefined &&
      Number.isFinite(patch.minSalaryIDR) &&
      patch.minSalaryIDR >= 0
        ? patch.minSalaryIDR
        : existing.minSalaryIDR;

    const rawMax =
      patch.maxSalaryIDR !== undefined &&
      Number.isFinite(patch.maxSalaryIDR) &&
      patch.maxSalaryIDR >= 0
        ? patch.maxSalaryIDR
        : existing.maxSalaryIDR;

    const updated: Job = {
      ...existing,
      title,
      minSalaryIDR: Math.min(rawMin, rawMax),
      maxSalaryIDR: Math.max(rawMin, rawMax),
    };

    if (patch.position3D === null) {
      delete updated.position3D;
    } else if (patch.position3D !== undefined) {
      const sanitizedPos = sanitizePosition3D(patch.position3D);
      if (sanitizedPos !== undefined) {
        updated.position3D = sanitizedPos;
      }
    }

    return updated;
  });

  const nextState: LocalStorageState = {
    ...current,
    jobs: nextJobs,
  };
  saveState(nextState, storage);
  return nextState;
}

export function updateJobPosition(
  id: string,
  position3D: Position3D | null,
  storage?: StorageLike
): LocalStorageState {
  return updateJob(id, { position3D }, storage);
}

export function deleteJob(
  id: string,
  storage?: StorageLike
): LocalStorageState {
  const current = loadState(storage);
  const nextState: LocalStorageState = {
    ...current,
    jobs: current.jobs.filter((item) => item.id !== id),
  };
  saveState(nextState, storage);
  return nextState;
}

export function mergeQuotesCache(
  quotes: readonly DailyQuoteDTO[],
  syncedAt = new Date().toISOString(),
  storage?: StorageLike
): LocalStorageState {
  const current = loadState(storage);
  const nextCache = { ...current.quotesCache };

  for (const quote of quotes) {
    const sanitized = sanitizeQuote(quote);
    if (sanitized) {
      nextCache[sanitized.symbol] = sanitized;
    }
  }

  const nextState: LocalStorageState = {
    ...current,
    quotesCache: nextCache,
    lastSyncedAt: syncedAt,
  };
  saveState(nextState, storage);
  return nextState;
}

export function removeQuoteFromCache(
  symbol: string,
  storage?: StorageLike
): LocalStorageState {
  const current = loadState(storage);
  const key = symbol.trim().toUpperCase();
  const nextCache = { ...current.quotesCache };
  delete nextCache[key];

  const nextState: LocalStorageState = {
    ...current,
    quotesCache: nextCache,
  };
  saveState(nextState, storage);
  return nextState;
}

export function resetStorage(storage?: StorageLike): LocalStorageState {
  const store = storage ?? getDefaultStorage();
  if (store) {
    try {
      store.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors on reset.
    }
  }
  return createEmptyState();
}
