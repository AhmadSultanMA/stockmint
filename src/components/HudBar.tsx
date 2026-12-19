'use client';

import { useEffect, useRef, useState } from 'react';
import type { PortfolioMetrics } from '@/lib/types';
import { formatIDR } from '@/lib/yield-math';

export interface HudBarProps {
  portfolio: PortfolioMetrics;
  demoMode: boolean;
  lastSyncedAt: string | null;
  isSyncing: boolean;
  syncError?: string | null;
  onToggleDemo: (enabled: boolean) => void;
  onSyncQuotes: () => void;
  onOpenHoldings: () => void;
}

function formatSyncTimestamp(iso: string | null): string {
  if (!iso) {
    return 'Not synced';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Not synced';
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function getAccumulatorDecimals(perSecondIDR: number): number {
  if (perSecondIDR <= 0) {
    return 2;
  }
  if (perSecondIDR < 0.01) {
    return 4;
  }
  if (perSecondIDR < 1) {
    return 3;
  }
  return 2;
}

export function HudBar({
  portfolio,
  demoMode,
  lastSyncedAt,
  isSyncing,
  syncError,
  onToggleDemo,
  onSyncQuotes,
  onOpenHoldings,
}: HudBarProps) {
  const [accumulatedIDR, setAccumulatedIDR] = useState(0);
  const accRef = useRef(0);
  const rateRef = useRef(portfolio.totalPerSecondIDR);

  useEffect(() => {
    rateRef.current = portfolio.totalPerSecondIDR;
  }, [portfolio.totalPerSecondIDR]);

  // Smooth client-side float accumulator with zero API polling.
  useEffect(() => {
    let rafId = 0;
    let lastFrameMs = performance.now();
    let lastCommitMs = lastFrameMs;

    const tick = (nowMs: number) => {
      const deltaSec = Math.max(0, (nowMs - lastFrameMs) / 1000);
      lastFrameMs = nowMs;

      const rate = rateRef.current;
      if (Number.isFinite(rate) && rate > 0) {
        accRef.current += rate * deltaSec;
      }

      if (nowMs - lastCommitMs >= 50) {
        lastCommitMs = nowMs;
        setAccumulatedIDR(accRef.current);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  const rateDecimals = getAccumulatorDecimals(portfolio.totalPerSecondIDR);
  const isMinting = portfolio.totalPerSecondIDR > 0;

  return (
    <header
      aria-label="StockMint portfolio telemetry"
      className="pointer-events-none fixed inset-x-0 top-0 z-30 p-3 sm:p-4"
    >
      <div className="pointer-events-auto mx-auto flex max-w-7xl flex-col gap-3 rounded-2xl border border-zinc-800/90 bg-zinc-950/85 px-4 py-3 text-zinc-100 shadow-2xl shadow-black/50 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Brand & Factory Tier Status */}
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 shadow-inner">
              <span className="font-mono text-sm font-bold tracking-tight">SM</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-tight text-zinc-50 sm:text-base">
                  StockMint 3D
                </h1>
                <span
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    borderColor: `${portfolio.highestTier.accent}55`,
                    backgroundColor: `${portfolio.highestTier.color}26`,
                    color: portfolio.highestTier.accent,
                  }}
                >
                  Lv.{portfolio.highestTier.level} {portfolio.highestTier.name}
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                {portfolio.machineCount}{' '}
                {portfolio.machineCount === 1 ? 'machine' : 'machines'} · Daily sync:{' '}
                <span className="text-zinc-300">{formatSyncTimestamp(lastSyncedAt)}</span>
              </p>
            </div>
          </div>

          {/* Action Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleDemo(!demoMode)}
              aria-pressed={demoMode}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-emerald-400/60 ${
                demoMode
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-zinc-700/80 bg-zinc-900/80 text-zinc-300 hover:border-zinc-600 hover:text-zinc-100'
              }`}
            >
              {demoMode ? 'Demo: ON' : 'Demo: OFF'}
            </button>

            <button
              type="button"
              onClick={onSyncQuotes}
              disabled={isSyncing}
              title={syncError ?? 'Fetch latest 24h cached daily quotes'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900/80 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-emerald-400/60"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isSyncing
                    ? 'animate-ping bg-amber-400'
                    : syncError
                      ? 'bg-rose-400'
                      : 'bg-emerald-400'
                }`}
              />
              {isSyncing ? 'Syncing…' : 'Sync Daily'}
            </button>

            <button
              type="button"
              onClick={onOpenHoldings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30 focus:outline-none focus:ring-2 focus:ring-emerald-400/70"
            >
              <span>Holdings</span>
              <span className="rounded bg-emerald-400/20 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-emerald-200">
                {portfolio.machineCount}
              </span>
            </button>
          </div>
        </div>

        {/* Metrics Telemetry Row */}
        <div className="grid grid-cols-2 gap-2 border-t border-zinc-800/80 pt-2.5 sm:grid-cols-3">
          {/* Total Equity */}
          <div className="rounded-xl border border-zinc-800/70 bg-zinc-900/60 px-2.5 py-1.5 sm:px-3 sm:py-2">
            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 sm:text-[11px]">
              Total Equity (IDR)
            </div>
            <div className="mt-0.5 truncate font-mono text-sm font-semibold tabular-nums text-zinc-50 sm:text-lg">
              {formatIDR(portfolio.totalEquityIDR)}
            </div>
          </div>

          {/* Predicted Annual Yield */}
          <div className="rounded-xl border border-zinc-800/70 bg-zinc-900/60 px-2.5 py-1.5 sm:px-3 sm:py-2">
            <div className="flex items-center justify-between gap-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-400 sm:text-[11px]">
              <span className="truncate">Annual Yield</span>
              <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-emerald-300">
                {portfolio.weightedYieldPct.toFixed(2)}%
              </span>
            </div>
            <div className="mt-0.5 truncate font-mono text-sm font-semibold tabular-nums text-zinc-50 sm:text-lg">
              {formatIDR(portfolio.totalAnnualDividendIDR)}
              <span className="ml-1 text-xs font-normal text-zinc-400">/yr</span>
            </div>
          </div>

          {/* Live Accumulating IDR/s Counter */}
          <div className="col-span-2 rounded-xl border border-emerald-500/25 bg-emerald-950/25 px-2.5 py-1.5 sm:col-span-1 sm:px-3 sm:py-2">
            <div className="flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-wider text-emerald-300/90">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${
                    isMinting ? 'animate-pulse bg-emerald-400' : 'bg-zinc-600'
                  }`}
                />
                Live Minting (Session)
              </span>
              {accumulatedIDR > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    accRef.current = 0;
                    setAccumulatedIDR(0);
                  }}
                  className="text-[10px] font-normal normal-case text-emerald-300/70 underline-offset-2 hover:text-emerald-200 hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="font-mono text-base font-semibold tabular-nums text-emerald-300 sm:text-lg">
                +{formatIDR(accumulatedIDR, { decimals: rateDecimals })}
              </span>
              <span className="font-mono text-xs tabular-nums text-emerald-200/80">
                {formatIDR(portfolio.totalPerSecondIDR, { decimals: rateDecimals })}/s
              </span>
            </div>
          </div>
        </div>

        {syncError && (
          <p
            role="status"
            className="rounded-lg border border-rose-500/30 bg-rose-950/40 px-3 py-1.5 text-xs text-rose-200"
          >
            Daily sync note: {syncError}
          </p>
        )}
      </div>
    </header>
  );
}
