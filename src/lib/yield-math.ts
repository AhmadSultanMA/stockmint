import { BASE_LEVEL_TIER, getLevelTier } from './levels';
import {
  DEFAULT_SHARES_PER_LOT,
  MONTHS_PER_YEAR,
  SECONDS_PER_YEAR,
  type DailyQuoteDTO,
  type Holding,
  type HoldingMetrics,
  type Job,
  type JobMetrics,
  type Market,
  type PortfolioMetrics,
  type QuoteSource,
  type SalaryBasis,
} from './types';

function toNonNegativeFinite(value: number | undefined | null): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

/**
 * Normalizes a stock ticker for consistent quote lookup.
 * IDX symbols default to the `.JK` suffix when omitted.
 */
export function normalizeTicker(ticker: string, market: Market): string {
  const cleaned = ticker.trim().toUpperCase();
  if (!cleaned) {
    return '';
  }
  if (market === 'IDX' && !cleaned.endsWith('.JK')) {
    return `${cleaned}.JK`;
  }
  return cleaned;
}

/**
 * Computes total share count for a holding using its lot multiplier.
 */
export function resolveShares(
  holding: Pick<Holding, 'lots' | 'sharesPerLot' | 'market'>
): number {
  const lots = toNonNegativeFinite(holding.lots) ?? 0;
  const sharesPerLot =
    typeof holding.sharesPerLot === 'number' &&
    Number.isFinite(holding.sharesPerLot) &&
    holding.sharesPerLot > 0
      ? holding.sharesPerLot
      : DEFAULT_SHARES_PER_LOT[holding.market];

  return lots * sharesPerLot;
}

/**
 * Computes weighted average buy price (IDR per share) when adding shares:
 * `(oldShares * oldAvg + addedShares * addPrice) / (oldShares + addedShares)`
 */
export function calculateWeightedAvgBuyPrice(
  oldShares: number,
  oldAvgBuyPriceIDR: number,
  addedShares: number,
  addBuyPriceIDR: number
): number {
  const safeOldShares = toNonNegativeFinite(oldShares) ?? 0;
  const safeOldAvg = toNonNegativeFinite(oldAvgBuyPriceIDR) ?? 0;
  const safeAddedShares = toNonNegativeFinite(addedShares) ?? 0;
  const safeAddPrice = toNonNegativeFinite(addBuyPriceIDR) ?? 0;
  const totalShares = safeOldShares + safeAddedShares;

  if (totalShares <= 0) {
    return 0;
  }

  const weighted =
    (safeOldShares * safeOldAvg + safeAddedShares * safeAddPrice) / totalShares;
  return Math.round(weighted * 10000) / 10000;
}

export interface CalculationOptions {
  jobs?: readonly Job[];
  salaryBasis?: SalaryBasis;
}

/**
 * Resolves monthly salary from `[minSalaryIDR, maxSalaryIDR]` for the active view basis.
 */
export function resolveMonthlySalaryByBasis(
  job: Pick<Job, 'minSalaryIDR' | 'maxSalaryIDR'>,
  basis: SalaryBasis = 'mid'
): {
  minSalaryIDR: number;
  maxSalaryIDR: number;
  midSalaryIDR: number;
  monthlySalaryIDR: number;
} {
  const rawMin = toNonNegativeFinite(job.minSalaryIDR) ?? 0;
  const rawMax = toNonNegativeFinite(job.maxSalaryIDR) ?? rawMin;
  const minSalaryIDR = Math.min(rawMin, rawMax);
  const maxSalaryIDR = Math.max(rawMin, rawMax);
  const midSalaryIDR = (minSalaryIDR + maxSalaryIDR) / 2;

  const monthlySalaryIDR =
    basis === 'min'
      ? minSalaryIDR
      : basis === 'max'
        ? maxSalaryIDR
        : midSalaryIDR;

  return {
    minSalaryIDR,
    maxSalaryIDR,
    midSalaryIDR,
    monthlySalaryIDR,
  };
}

/**
 * Calculates monthly, annual, and per-second IDR drip for a job's salary range.
 */
export function calculateJobMetrics(
  job: Job,
  basis: SalaryBasis = 'mid'
): JobMetrics {
  const { minSalaryIDR, maxSalaryIDR, midSalaryIDR, monthlySalaryIDR } =
    resolveMonthlySalaryByBasis(job, basis);
  const annualSalaryIDR = monthlySalaryIDR * MONTHS_PER_YEAR;
  const perSecondIDR = annualSalaryIDR / SECONDS_PER_YEAR;

  return {
    job,
    basis,
    minSalaryIDR,
    maxSalaryIDR,
    midSalaryIDR,
    monthlySalaryIDR,
    annualSalaryIDR,
    perSecondIDR,
  };
}

/**
 * Calculates equity, unrealized P&L, predicted annual dividend, per-second IDR rate,
 * and machine level tier for a single holding (Real Mode Only — market price & yield
 * come strictly from the daily quote snapshot).
 */
export function calculateHoldingMetrics(
  holding: Holding,
  quote: DailyQuoteDTO | null
): HoldingMetrics {
  const shares = resolveShares(holding);

  const quotePrice = toNonNegativeFinite(quote?.priceIDR);
  const hasQuotePrice = quote !== null && quotePrice !== null;
  const effectivePriceIDR = quotePrice ?? 0;

  const quoteYield = toNonNegativeFinite(quote?.dividendYieldPct);
  const effectiveYieldPct = quoteYield ?? 0;

  const priceSource: QuoteSource | 'missing' = hasQuotePrice
    ? quote.source
    : 'missing';

  const rawAvgBuy = toNonNegativeFinite(holding.avgBuyPriceIDR);
  const hasAvgBuyPrice = rawAvgBuy !== null;
  const avgBuyPriceIDR = rawAvgBuy ?? effectivePriceIDR;
  const costBasisIDR = shares * avgBuyPriceIDR;

  const equityIDR = shares * effectivePriceIDR;
  const unrealizedPnlIDR = hasQuotePrice
    ? (effectivePriceIDR - avgBuyPriceIDR) * shares
    : 0;
  const unrealizedPnlPct =
    hasQuotePrice && costBasisIDR > 0
      ? (unrealizedPnlIDR / costBasisIDR) * 100
      : 0;

  const annualDividendIDR = equityIDR * (effectiveYieldPct / 100);
  const perSecondIDR = annualDividendIDR / SECONDS_PER_YEAR;
  const tier = getLevelTier(equityIDR);

  return {
    holding,
    quote,
    shares,
    effectivePriceIDR,
    effectiveYieldPct,
    avgBuyPriceIDR,
    hasAvgBuyPrice,
    costBasisIDR,
    unrealizedPnlIDR,
    unrealizedPnlPct,
    priceSource,
    equityIDR,
    annualDividendIDR,
    perSecondIDR,
    tier,
  };
}

/**
 * Aggregates metrics across all user holdings and active jobs.
 */
export function calculatePortfolioMetrics(
  holdings: readonly Holding[],
  quotesBySymbol: Readonly<Record<string, DailyQuoteDTO | undefined>>,
  options?: CalculationOptions
): PortfolioMetrics {
  const salaryBasis: SalaryBasis = options?.salaryBasis ?? 'mid';
  const holdingMetrics: HoldingMetrics[] = [];
  let totalEquityIDR = 0;
  let totalCostBasisIDR = 0;
  let pricedCostBasisIDR = 0;
  let totalUnrealizedPnlIDR = 0;
  let totalAnnualDividendIDR = 0;
  let dividendPerSecondIDR = 0;
  let highestTier = BASE_LEVEL_TIER;

  for (const holding of holdings) {
    const normalized = normalizeTicker(holding.ticker, holding.market);
    const quote =
      quotesBySymbol[holding.ticker] ?? quotesBySymbol[normalized] ?? null;
    const metrics = calculateHoldingMetrics(holding, quote);

    holdingMetrics.push(metrics);
    totalEquityIDR += metrics.equityIDR;
    totalCostBasisIDR += metrics.costBasisIDR;
    if (metrics.priceSource !== 'missing') {
      pricedCostBasisIDR += metrics.costBasisIDR;
      totalUnrealizedPnlIDR += metrics.unrealizedPnlIDR;
    }
    totalAnnualDividendIDR += metrics.annualDividendIDR;
    dividendPerSecondIDR += metrics.perSecondIDR;

    if (metrics.tier.level > highestTier.level) {
      highestTier = metrics.tier;
    }
  }

  const totalUnrealizedPnlPct =
    pricedCostBasisIDR > 0
      ? (totalUnrealizedPnlIDR / pricedCostBasisIDR) * 100
      : 0;

  const jobsInput = options?.jobs ?? [];
  const jobMetrics: JobMetrics[] = [];
  let totalMinMonthlySalaryIDR = 0;
  let totalMaxMonthlySalaryIDR = 0;
  let totalMonthlySalaryIDR = 0;
  let totalAnnualSalaryIDR = 0;
  let salaryPerSecondIDR = 0;

  for (const job of jobsInput) {
    const jm = calculateJobMetrics(job, salaryBasis);
    jobMetrics.push(jm);
    totalMinMonthlySalaryIDR += jm.minSalaryIDR;
    totalMaxMonthlySalaryIDR += jm.maxSalaryIDR;
    totalMonthlySalaryIDR += jm.monthlySalaryIDR;
    totalAnnualSalaryIDR += jm.annualSalaryIDR;
    salaryPerSecondIDR += jm.perSecondIDR;
  }

  const weightedYieldPct =
    totalEquityIDR > 0 ? (totalAnnualDividendIDR / totalEquityIDR) * 100 : 0;

  return {
    holdings: holdingMetrics,
    jobs: jobMetrics,
    salaryBasis,
    totalEquityIDR,
    totalCostBasisIDR,
    totalUnrealizedPnlIDR,
    totalUnrealizedPnlPct,
    totalAnnualDividendIDR,
    dividendPerSecondIDR,
    totalMinMonthlySalaryIDR,
    totalMaxMonthlySalaryIDR,
    totalMonthlySalaryIDR,
    totalAnnualSalaryIDR,
    salaryPerSecondIDR,
    totalPerSecondIDR: dividendPerSecondIDR + salaryPerSecondIDR,
    weightedYieldPct,
    machineCount: holdingMetrics.length,
    jobCount: jobMetrics.length,
    highestTier,
  };
}

/**
 * Maps an arbitrary IDR/second rate to a bounded 3D particle spawn rate
 * (particles/sec) using a logarithmic curve so tiny yields visibly drip
 * without stalling and huge yields never flood the GPU.
 */
export function getVisualDripRate(perSecondIDR: number): number {
  if (!Number.isFinite(perSecondIDR) || perSecondIDR <= 0) {
    return 0;
  }
  const rate = 0.35 + Math.log10(1 + perSecondIDR * 10) * 2.2;
  return Math.min(12, Math.max(0.35, rate));
}

/**
 * Formats an IDR value for HUD display.
 */
export function formatIDR(
  amount: number,
  options?: { decimals?: number; compact?: boolean }
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const decimals = options?.decimals ?? 0;

  if (options?.compact) {
    const abs = Math.abs(safe);
    const sign = safe < 0 ? '-' : '';
    if (abs >= 1_000_000_000) {
      return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2)}B`;
    }
    if (abs >= 1_000_000) {
      return `${sign}Rp ${(abs / 1_000_000).toFixed(2)}M`;
    }
    if (abs >= 1_000) {
      return `${sign}Rp ${(abs / 1_000).toFixed(1)}K`;
    }
  }

  const formatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);

  return `Rp ${formatted}`;
}

/**
 * Formats a signed IDR P&L value (`+Rp ...`, `-Rp ...`, `Rp 0`).
 */
export function formatSignedIDR(
  amount: number,
  options?: { decimals?: number; compact?: boolean }
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (Math.abs(safe) < 0.005) {
    return formatIDR(0, options);
  }
  const absFormatted = formatIDR(Math.abs(safe), options);
  return safe > 0 ? `+${absFormatted}` : `-${absFormatted}`;
}

/**
 * Formats a signed percentage (`+12.34%`, `-4.50%`, `0.00%`).
 */
export function formatSignedPct(pct: number, decimals = 2): string {
  const safe = Number.isFinite(pct) ? pct : 0;
  if (Math.abs(safe) < 0.005) {
    return `${(0).toFixed(decimals)}%`;
  }
  const sign = safe > 0 ? '+' : '-';
  return `${sign}${Math.abs(safe).toFixed(decimals)}%`;
}
