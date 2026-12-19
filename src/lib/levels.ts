import type { LevelTier, LevelTierId } from './types';

export const LEVEL_TIERS: readonly LevelTier[] = [
  {
    level: 1,
    name: 'Starter Press',
    minEquityIDR: 0,
    maxEquityIDR: 999_999,
    color: '#64748b',
    accent: '#94a3b8',
  },
  {
    level: 2,
    name: 'Bronze Mint',
    minEquityIDR: 1_000_000,
    maxEquityIDR: 9_999_999,
    color: '#b45309',
    accent: '#f59e0b',
  },
  {
    level: 3,
    name: 'Silver Foundry',
    minEquityIDR: 10_000_000,
    maxEquityIDR: 49_999_999,
    color: '#94a3b8',
    accent: '#e2e8f0',
  },
  {
    level: 4,
    name: 'Gold Engine',
    minEquityIDR: 50_000_000,
    maxEquityIDR: 249_999_999,
    color: '#d97706',
    accent: '#fde047',
  },
  {
    level: 5,
    name: 'Sovereign Vault',
    minEquityIDR: 250_000_000,
    maxEquityIDR: null,
    color: '#0f766e',
    accent: '#2dd4bf',
  },
] as const;

export const BASE_LEVEL_TIER: LevelTier = LEVEL_TIERS[0]!;

/**
 * Resolves the machine progression tier for a given IDR equity value.
 */
export function getLevelTier(equityIDR: number): LevelTier {
  const safeEquity = Number.isFinite(equityIDR) && equityIDR > 0 ? equityIDR : 0;

  for (let i = LEVEL_TIERS.length - 1; i >= 0; i -= 1) {
    const tier = LEVEL_TIERS[i]!;
    if (safeEquity >= tier.minEquityIDR) {
      return tier;
    }
  }

  return BASE_LEVEL_TIER;
}

/**
 * Returns the next tier above `level`, or `null` if already at max tier.
 */
export function getNextLevelTier(level: LevelTierId): LevelTier | null {
  const idx = LEVEL_TIERS.findIndex((tier) => tier.level === level);
  if (idx === -1 || idx >= LEVEL_TIERS.length - 1) {
    return null;
  }
  return LEVEL_TIERS[idx + 1] ?? null;
}

export interface LevelProgress {
  current: LevelTier;
  next: LevelTier | null;
  progressPct: number;
  remainingIDR: number;
}

/**
 * Computes progress toward the next machine tier (0..100).
 */
export function getLevelProgress(equityIDR: number): LevelProgress {
  const safeEquity = Number.isFinite(equityIDR) && equityIDR > 0 ? equityIDR : 0;
  const current = getLevelTier(safeEquity);
  const next = getNextLevelTier(current.level);

  if (!next) {
    return {
      current,
      next: null,
      progressPct: 100,
      remainingIDR: 0,
    };
  }

  const span = next.minEquityIDR - current.minEquityIDR;
  const gained = Math.max(0, safeEquity - current.minEquityIDR);
  const progressPct = span > 0 ? Math.min(100, (gained / span) * 100) : 100;
  const remainingIDR = Math.max(0, next.minEquityIDR - safeEquity);

  return {
    current,
    next,
    progressPct,
    remainingIDR,
  };
}
