export type QuoteSource = 'live' | 'cache' | 'fallback';

export type Market = 'IDX' | 'US' | 'GLOBAL';

export type LevelTierId = 1 | 2 | 3 | 4 | 5;

export type ThemeMode = 'dark' | 'light';

export const SECONDS_PER_YEAR = 31_536_000;

export const DEFAULT_SHARES_PER_LOT: Record<Market, number> = {
  IDX: 100,
  US: 1,
  GLOBAL: 1,
};

/**
 * Serialized representation of the shared DailyQuote DB record.
 */
export interface DailyQuoteDTO {
  symbol: string;
  priceNative: number;
  currency: string;
  priceIDR: number;
  dividendYieldPct: number;
  fxRateToIDR: number;
  source: QuoteSource;
  fetchedAt: string;
  nextRefreshAt: string;
}

/**
 * User holding persisted in browser localStorage.
 */
export interface Holding {
  id: string;
  ticker: string;
  market: Market;
  lots: number;
  sharesPerLot: number;
  manualPriceIDR?: number;
  manualYieldPct?: number;
  createdAt: string;
}

/**
 * Machine progression tier derived from a holding's IDR equity.
 */
export interface LevelTier {
  level: LevelTierId;
  name: string;
  minEquityIDR: number;
  maxEquityIDR: number | null;
  color: string;
  accent: string;
}

/**
 * Derived calculation output for a single holding.
 */
export interface HoldingMetrics {
  holding: Holding;
  quote: DailyQuoteDTO | null;
  shares: number;
  effectivePriceIDR: number;
  effectiveYieldPct: number;
  isManualPrice: boolean;
  isManualYield: boolean;
  priceSource: QuoteSource | 'manual' | 'missing';
  equityIDR: number;
  annualDividendIDR: number;
  perSecondIDR: number;
  tier: LevelTier;
}

/**
 * Aggregated calculation output across the user's portfolio.
 */
export interface PortfolioMetrics {
  holdings: HoldingMetrics[];
  totalEquityIDR: number;
  totalAnnualDividendIDR: number;
  totalPerSecondIDR: number;
  weightedYieldPct: number;
  machineCount: number;
  highestTier: LevelTier;
}

/**
 * Schema for localStorage JSON backup export/import.
 */
export interface HoldingsExportPayload {
  version: 1;
  exportedAt: string;
  holdings: Holding[];
}

/**
 * Client-side localStorage state shape.
 */
export interface LocalStorageState {
  holdings: Holding[];
  demoMode: boolean;
  quotesCache: Record<string, DailyQuoteDTO>;
  lastSyncedAt: string | null;
  theme?: ThemeMode;
}
