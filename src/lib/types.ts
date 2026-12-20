export type QuoteSource = 'live' | 'cache' | 'fallback';

export type Market = 'IDX' | 'US' | 'GLOBAL';

export type LevelTierId = 1 | 2 | 3 | 4 | 5;

export type ThemeMode = 'dark' | 'light';

export type SalaryBasis = 'min' | 'mid' | 'max';

export const SECONDS_PER_YEAR = 31_536_000;
export const MONTHS_PER_YEAR = 12;

/**
 * Half-extent (in world units) of the draggable 3D factory floor bounds [-28, 28].
 */
export const FLOOR_BOUNDS_HALF_EXTENT = 28;

export const DEFAULT_SHARES_PER_LOT: Record<Market, number> = {
  IDX: 100,
  US: 1,
  GLOBAL: 1,
};

/**
 * Persisted 3D floor coordinates (Y is fixed on the y=0 floor plane).
 */
export interface Position3D {
  x: number;
  z: number;
}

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
 * User stock holding persisted in browser localStorage (Real Mode Only).
 */
export interface Holding {
  id: string;
  ticker: string;
  market: Market;
  lots: number;
  sharesPerLot: number;
  avgBuyPriceIDR?: number;
  position3D?: Position3D;
  createdAt: string;
}

/**
 * User job / active income role (monthly salary range) persisted in browser localStorage.
 */
export interface Job {
  id: string;
  title: string;
  minSalaryIDR: number;
  maxSalaryIDR: number;
  position3D?: Position3D;
  createdAt: string;
}

/**
 * Derived calculation output for a single job's monthly salary range.
 */
export interface JobMetrics {
  job: Job;
  basis: SalaryBasis;
  minSalaryIDR: number;
  maxSalaryIDR: number;
  midSalaryIDR: number;
  monthlySalaryIDR: number;
  annualSalaryIDR: number;
  perSecondIDR: number;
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
 * Derived calculation output for a single holding (Real Mode Only).
 */
export interface HoldingMetrics {
  holding: Holding;
  quote: DailyQuoteDTO | null;
  shares: number;
  effectivePriceIDR: number;
  effectiveYieldPct: number;
  avgBuyPriceIDR: number;
  hasAvgBuyPrice: boolean;
  costBasisIDR: number;
  unrealizedPnlIDR: number;
  unrealizedPnlPct: number;
  priceSource: QuoteSource | 'missing';
  equityIDR: number;
  annualDividendIDR: number;
  perSecondIDR: number;
  tier: LevelTier;
}

/**
 * Aggregated calculation output across the user's portfolio and jobs.
 */
export interface PortfolioMetrics {
  holdings: HoldingMetrics[];
  jobs: JobMetrics[];
  salaryBasis: SalaryBasis;
  totalEquityIDR: number;
  totalCostBasisIDR: number;
  totalUnrealizedPnlIDR: number;
  totalUnrealizedPnlPct: number;
  totalAnnualDividendIDR: number;
  dividendPerSecondIDR: number;
  totalMinMonthlySalaryIDR: number;
  totalMaxMonthlySalaryIDR: number;
  totalMonthlySalaryIDR: number;
  totalAnnualSalaryIDR: number;
  salaryPerSecondIDR: number;
  totalPerSecondIDR: number;
  weightedYieldPct: number;
  machineCount: number;
  jobCount: number;
  highestTier: LevelTier;
}

/**
 * Client-side localStorage state shape.
 */
export interface LocalStorageState {
  holdings: Holding[];
  jobs: Job[];
  salaryBasis?: SalaryBasis;
  quotesCache: Record<string, DailyQuoteDTO>;
  lastSyncedAt: string | null;
  theme?: ThemeMode;
}
