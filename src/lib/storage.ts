import {
  DEFAULT_SHARES_PER_LOT,
  FLOOR_BOUNDS_HALF_EXTENT,
  type DailyQuoteDTO,
  type Holding,
  type HoldingsExportPayload,
  type LocalStorageState,
  type Market,
  type Position3D,
  type QuoteSource,
  type ThemeMode,
} from './types';
import { normalizeTicker } from './yield-math';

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
  manualPriceIDR?: number;
  manualYieldPct?: number;
  position3D?: Position3D;
}

export interface UpdateHoldingInput {
  ticker?: string;
  market?: Market;
  lots?: number;
  sharesPerLot?: number;
  manualPriceIDR?: number | null;
  manualYieldPct?: number | null;
  position3D?: Position3D | null;
}

const VALID_MARKETS = new Set<Market>(['IDX', 'US', 'GLOBAL']);
const VALID_SOURCES = new Set<QuoteSource>(['live', 'cache', 'fallback']);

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
    demoMode: false,
    quotesCache: {},
    lastSyncedAt: null,
    theme: 'dark',
  };
}

export function getDemoSeed(): {
  holdings: Holding[];
  quotesCache: Record<string, DailyQuoteDTO>;
} {
  const now = new Date().toISOString();
  const nextRefresh = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const holdings: Holding[] = [
    {
      id: 'demo-bbca',
      ticker: 'BBCA.JK',
      market: 'IDX',
      lots: 20,
      sharesPerLot: 100,
      createdAt: now,
    },
    {
      id: 'demo-bbri',
      ticker: 'BBRI.JK',
      market: 'IDX',
      lots: 120,
      sharesPerLot: 100,
      createdAt: now,
    },
    {
      id: 'demo-tlkm',
      ticker: 'TLKM.JK',
      market: 'IDX',
      lots: 15,
      sharesPerLot: 100,
      createdAt: now,
    },
    {
      id: 'demo-aapl',
      ticker: 'AAPL',
      market: 'US',
      lots: 5,
      sharesPerLot: 1,
      createdAt: now,
    },
    {
      id: 'demo-ko',
      ticker: 'KO',
      market: 'US',
      lots: 12,
      sharesPerLot: 1,
      createdAt: now,
    },
  ];

  const quotesCache: Record<string, DailyQuoteDTO> = {
    'BBCA.JK': {
      symbol: 'BBCA.JK',
      priceNative: 9800,
      currency: 'IDR',
      priceIDR: 9800,
      dividendYieldPct: 2.85,
      fxRateToIDR: 1,
      source: 'fallback',
      fetchedAt: now,
      nextRefreshAt: nextRefresh,
    },
    'BBRI.JK': {
      symbol: 'BBRI.JK',
      priceNative: 4650,
      currency: 'IDR',
      priceIDR: 4650,
      dividendYieldPct: 6.8,
      fxRateToIDR: 1,
      source: 'fallback',
      fetchedAt: now,
      nextRefreshAt: nextRefresh,
    },
    'TLKM.JK': {
      symbol: 'TLKM.JK',
      priceNative: 2950,
      currency: 'IDR',
      priceIDR: 2950,
      dividendYieldPct: 5.9,
      fxRateToIDR: 1,
      source: 'fallback',
      fetchedAt: now,
      nextRefreshAt: nextRefresh,
    },
    AAPL: {
      symbol: 'AAPL',
      priceNative: 225,
      currency: 'USD',
      priceIDR: 3_600_000,
      dividendYieldPct: 0.45,
      fxRateToIDR: 16_000,
      source: 'fallback',
      fetchedAt: now,
      nextRefreshAt: nextRefresh,
    },
    KO: {
      symbol: 'KO',
      priceNative: 64,
      currency: 'USD',
      priceIDR: 1_024_000,
      dividendYieldPct: 3.1,
      fxRateToIDR: 16_000,
      source: 'fallback',
      fetchedAt: now,
      nextRefreshAt: nextRefresh,
    },
  };

  return { holdings, quotesCache };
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

  const manualPriceIDR = sanitizeOptionalNonNegative(raw.manualPriceIDR);
  const manualYieldPct = sanitizeOptionalNonNegative(raw.manualYieldPct);
  const position3D = sanitizePosition3D(raw.position3D);

  const holding: Holding = {
    id,
    ticker,
    market,
    lots,
    sharesPerLot,
    createdAt,
  };

  if (manualPriceIDR !== undefined) {
    holding.manualPriceIDR = manualPriceIDR;
  }
  if (manualYieldPct !== undefined) {
    holding.manualYieldPct = manualYieldPct;
  }
  if (position3D !== undefined) {
    holding.position3D = position3D;
  }

  return holding;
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

    const quotesCache: Record<string, DailyQuoteDTO> = {};
    if (isRecord(parsed.quotesCache)) {
      for (const [key, value] of Object.entries(parsed.quotesCache)) {
        const sanitized = sanitizeQuote(value);
        if (sanitized) {
          quotesCache[key.trim().toUpperCase()] = sanitized;
        }
      }
    }

    const demoMode = typeof parsed.demoMode === 'boolean' ? parsed.demoMode : false;
    const lastSyncedAt =
      typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null;
    const theme: ThemeMode = parsed.theme === 'light' ? 'light' : 'dark';

    return {
      holdings,
      demoMode,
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

  const manualPriceIDR = sanitizeOptionalNonNegative(input.manualPriceIDR);
  const manualYieldPct = sanitizeOptionalNonNegative(input.manualYieldPct);
  const position3D = sanitizePosition3D(input.position3D);
  if (manualPriceIDR !== undefined) {
    holding.manualPriceIDR = manualPriceIDR;
  }
  if (manualYieldPct !== undefined) {
    holding.manualYieldPct = manualYieldPct;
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

    if (patch.manualPriceIDR === null) {
      delete updated.manualPriceIDR;
    } else if (patch.manualPriceIDR !== undefined) {
      const sanitized = sanitizeOptionalNonNegative(patch.manualPriceIDR);
      if (sanitized !== undefined) {
        updated.manualPriceIDR = sanitized;
      }
    }

    if (patch.manualYieldPct === null) {
      delete updated.manualYieldPct;
    } else if (patch.manualYieldPct !== undefined) {
      const sanitized = sanitizeOptionalNonNegative(patch.manualYieldPct);
      if (sanitized !== undefined) {
        updated.manualYieldPct = sanitized;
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

export function seedDemoPortfolio(storage?: StorageLike): LocalStorageState {
  const current = loadState(storage);
  const { holdings, quotesCache } = getDemoSeed();
  const nextState: LocalStorageState = {
    holdings,
    demoMode: true,
    quotesCache: {
      ...quotesCache,
      ...current.quotesCache,
    },
    lastSyncedAt: current.lastSyncedAt ?? new Date().toISOString(),
    theme: current.theme ?? 'dark',
  };
  saveState(nextState, storage);
  return nextState;
}

export function setDemoMode(
  enabled: boolean,
  storage?: StorageLike
): LocalStorageState {
  const current = loadState(storage);
  if (enabled && current.holdings.length === 0) {
    return seedDemoPortfolio(storage);
  }
  const nextState: LocalStorageState = {
    ...current,
    demoMode: enabled,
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

export function exportHoldingsJSON(holdings: readonly Holding[]): string {
  const payload: HoldingsExportPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    holdings: [...holdings],
  };
  return JSON.stringify(payload, null, 2);
}

export function parseHoldingsImportJSON(
  raw: string
): { ok: true; holdings: Holding[] } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax.' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Backup payload must be a JSON object.' };
  }

  if (parsed.version !== 1) {
    return { ok: false, error: 'Unsupported backup version (expected version 1).' };
  }

  if (!Array.isArray(parsed.holdings)) {
    return { ok: false, error: 'Backup payload is missing a valid holdings array.' };
  }

  const holdings: Holding[] = [];
  for (let i = 0; i < parsed.holdings.length; i += 1) {
    const sanitized = sanitizeHolding(parsed.holdings[i]);
    if (!sanitized) {
      return {
        ok: false,
        error: `Holding entry at index ${i} is invalid (requires ticker and non-negative lots).`,
      };
    }
    holdings.push(sanitized);
  }

  return { ok: true, holdings };
}

export function importHoldingsJSON(
  raw: string,
  storage?: StorageLike
):
  | { ok: true; state: LocalStorageState; count: number }
  | { ok: false; error: string } {
  const result = parseHoldingsImportJSON(raw);
  if (!result.ok) {
    return result;
  }

  const current = loadState(storage);
  const nextState: LocalStorageState = {
    ...current,
    holdings: result.holdings,
    demoMode: false,
  };
  saveState(nextState, storage);

  return { ok: true, state: nextState, count: result.holdings.length };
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
