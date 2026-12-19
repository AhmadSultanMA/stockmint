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

export interface CalculationOptions {
  /**
   * Real mode is the default (`false`): market price and dividend yield come
   * strictly from the daily quote snapshot.
   */
  allowManualOverrides?: boolean;
  jobs?: readonly Job[];
  salaryBasis?: SalaryBasis;
}

/**
 * Calculates monthly, annual, and per-second IDR drip for a job's monthly salary range.
 */
export function calculateJobMetrics(
  job: Job,
  basis: SalaryBasis = 'mid'
): JobMetrics {
  const rawMin = toNonNegativeFinite(job.minSalaryIDR) ?? 0;
  const rawMax = toNonNegativeFinite(job.maxSalaryIDR) ?? rawMin;
  const minSalary = Math.min(rawMin, rawMax);
  const maxSalary = Math.max(rawMin, rawMax);
  const midpointMonthlyIDR = (minSalary + maxSalary) / 2;

  const monthlySalaryIDR =
    basis === 'min'
      ? minSalary
      : basis === 'max'
        ? maxSalary
        : midpointMonthlyIDR;

  const annualSalaryIDR = monthlySalaryIDR * MONTHS_PER_YEAR;
  const perSecondIDR = annualSalaryIDR / SECONDS_PER_YEAR;

  return {
    job,
    basis,
    monthlySalaryIDR,
    midpointMonthlyIDR,
    annualSalaryIDR,
    perSecondIDR,
  };
}

/**
 * Calculates equity, predicted annual dividend, per-second IDR rate,
 * and machine level tier for a single holding.
 */
export function calculateHoldingMetrics(
  holding: Holding,
  quote: DailyQuoteDTO | null,
  options?: CalculationOptions
): HoldingMetrics {
  const allowManual = options?.allowManualOverrides ?? false;
  const shares = resolveShares(holding);

  const manualPrice = allowManual
    ? toNonNegativeFinite(holding.manualPriceIDR)
    : null;
  const quotePrice = toNonNegativeFinite(quote?.priceIDR);
  const isManualPrice = manualPrice !== null;
  const effectivePriceIDR = manualPrice ?? quotePrice ?? 0;

  const manualYield = allowManual
    ? toNonNegativeFinite(holding.manualYieldPct)
    : null;
  const quoteYield = toNonNegativeFinite(quote?.dividendYieldPct);
  const isManualYield = manualYield !== null;
  const effectiveYieldPct = manualYield ?? quoteYield ?? 0;

  let priceSource: QuoteSource | 'manual' | 'missing';
  if (isManualPrice) {
    priceSource = 'manual';
  } else if (quote && quotePrice !== null) {
    priceSource = quote.source;
  } else {
    priceSource = 'missing';
  }

  const equityIDR = shares * effectivePriceIDR;
  const annualDividendIDR = equityIDR * (effectiveYieldPct / 100);
  const perSecondIDR = annualDividendIDR / SECONDS_PER_YEAR;
  const tier = getLevelTier(equityIDR);

  return {
    holding,
    quote,
    shares,
    effectivePriceIDR,
    effectiveYieldPct,
    isManualPrice,
    isManualYield,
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
  const holdingMetrics: HoldingMetrics[] = [];
  let totalEquityIDR = 0;
  let totalAnnualDividendIDR = 0;
  let dividendPerSecondIDR = 0;
  let highestTier = BASE_LEVEL_TIER;

  for (const holding of holdings) {
    const normalized = normalizeTicker(holding.ticker, holding.market);
    const quote = quotesBySymbol[holding.ticker] ?? quotesBySymbol[normalized] ?? null;
    const metrics = calculateHoldingMetrics(holding, quote, options);

    holdingMetrics.push(metrics);
    totalEquityIDR += metrics.equityIDR;
    totalAnnualDividendIDR += metrics.annualDividendIDR;
    dividendPerSecondIDR += metrics.perSecondIDR;

    if (metrics.tier.level > highestTier.level) {
      highestTier = metrics.tier;
    }
  }

  const salaryBasis: SalaryBasis = options?.salaryBasis ?? 'mid';
  const jobsInput = options?.jobs ?? [];
  const jobMetrics: JobMetrics[] = [];
  let totalMonthlySalaryIDR = 0;
  let totalAnnualSalaryIDR = 0;
  let salaryPerSecondIDR = 0;

  for (const job of jobsInput) {
    const jm = calculateJobMetrics(job, salaryBasis);
    jobMetrics.push(jm);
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
    totalAnnualDividendIDR,
    dividendPerSecondIDR,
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
