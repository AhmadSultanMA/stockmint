'use client';

import { useEffect, useRef, useState } from 'react';
import type { PortfolioMetrics, SalaryBasis, ThemeMode } from '@/lib/types';
import { formatIDR, formatSignedIDR, formatSignedPct } from '@/lib/yield-math';

export interface HudBarProps {
  portfolio: PortfolioMetrics;
  theme: ThemeMode;
  lastSyncedAt: string | null;
  isSyncing: boolean;
  syncError?: string | null;
  resetCounter?: number;
  onToggleTheme: (next: ThemeMode) => void;
  onChangeSalaryBasis: (basis: SalaryBasis) => void;
  onSyncQuotes: () => void;
  onOpenAdd: () => void;
  onOpenAddJob: () => void;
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

export const MINTED_STORAGE_KEY = 'stockmint3d:minted:v1';
const MAX_OFFLINE_SECONDS = 7 * 24 * 60 * 60; // 7-day offline catch-up cap

interface SavedMintedState {
  amount: number;
  updatedAtMs: number;
  hasSavedRecord: boolean;
}

function readSavedMintedState(): SavedMintedState {
  if (typeof window === 'undefined') {
    return { amount: 0, updatedAtMs: Date.now(), hasSavedRecord: false };
  }
  try {
    const raw = window.localStorage.getItem(MINTED_STORAGE_KEY);
    if (!raw) {
      return { amount: 0, updatedAtMs: Date.now(), hasSavedRecord: false };
    }
    const parsed = JSON.parse(raw) as Partial<SavedMintedState>;
    const amount =
      typeof parsed.amount === 'number' &&
      Number.isFinite(parsed.amount) &&
      parsed.amount >= 0
        ? parsed.amount
        : 0;
    const updatedAtMs =
      typeof parsed.updatedAtMs === 'number' &&
      Number.isFinite(parsed.updatedAtMs)
        ? parsed.updatedAtMs
        : Date.now();
    return { amount, updatedAtMs, hasSavedRecord: true };
  } catch {
    return { amount: 0, updatedAtMs: Date.now(), hasSavedRecord: false };
  }
}

function writeSavedMintedState(amount: number, updatedAtMs = Date.now()): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(
      MINTED_STORAGE_KEY,
      JSON.stringify({ amount, updatedAtMs })
    );
  } catch {
    // Ignore storage quota/access errors.
  }
}

export function HudBar({
  portfolio,
  theme,
  lastSyncedAt,
  isSyncing,
  syncError,
  resetCounter = 0,
  onToggleTheme,
  onChangeSalaryBasis,
  onSyncQuotes,
  onOpenAdd,
  onOpenAddJob,
  onOpenHoldings,
}: HudBarProps) {
  const [accumulatedIDR, setAccumulatedIDR] = useState(0);
  const [offlineNote, setOfflineNote] = useState<string | null>(null);
  const accRef = useRef(0);
  const rateRef = useRef(portfolio.totalPerSecondIDR);

  useEffect(() => {
    rateRef.current = portfolio.totalPerSecondIDR;
  }, [portfolio.totalPerSecondIDR]);

  useEffect(() => {
    if (resetCounter === 0) {
      return;
    }
    accRef.current = 0;
    const timer = window.setTimeout(() => {
      setAccumulatedIDR(0);
      setOfflineNote(null);
      try {
        window.localStorage.removeItem(MINTED_STORAGE_KEY);
      } catch {
        // Ignore storage errors on reset.
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [resetCounter]);

  // Smooth client-side float accumulator persisted in localStorage with 7-day offline catch-up cap.
  useEffect(() => {
    const saved = readSavedMintedState();
    const rawOfflineSec = saved.hasSavedRecord
      ? Math.max(0, (Date.now() - saved.updatedAtMs) / 1000)
      : 0;
    const cappedOfflineSec = Math.min(MAX_OFFLINE_SECONDS, rawOfflineSec);
    accRef.current = saved.amount;

    let rafId = 0;
    let lastFrameMs = performance.now();
    let lastCommitMs = lastFrameMs;
    let lastSaveMs = lastFrameMs;
    let appliedOfflineCredit = !saved.hasSavedRecord || cappedOfflineSec < 2;

    const persistNow = () => {
      if (!appliedOfflineCredit && rateRef.current <= 0) {
        return;
      }
      writeSavedMintedState(accRef.current, Date.now());
    };

    const tick = (nowMs: number) => {
      const deltaSec = Math.max(0, (nowMs - lastFrameMs) / 1000);
      lastFrameMs = nowMs;

      const rate = rateRef.current;
      if (!appliedOfflineCredit && Number.isFinite(rate) && rate > 0) {
        appliedOfflineCredit = true;
        const offlineEarned = cappedOfflineSec * rate;
        accRef.current += offlineEarned;
        setAccumulatedIDR(accRef.current);
        writeSavedMintedState(accRef.current, Date.now());

        if (cappedOfflineSec >= 60 && offlineEarned > 0) {
          const hitCap = rawOfflineSec >= MAX_OFFLINE_SECONDS;
          const label = hitCap
            ? '7d cap'
            : cappedOfflineSec >= 86400
              ? `${(cappedOfflineSec / 86400).toFixed(1)}d away`
              : cappedOfflineSec >= 3600
                ? `${(cappedOfflineSec / 3600).toFixed(1)}h away`
                : `${Math.round(cappedOfflineSec / 60)}m away`;
          setOfflineNote(
            `+${formatIDR(offlineEarned, { compact: true })} (${label})`
          );
        }
      }

      if (Number.isFinite(rate) && rate > 0) {
        accRef.current += rate * deltaSec;
      }

      if (nowMs - lastCommitMs >= 50) {
        lastCommitMs = nowMs;
        setAccumulatedIDR(accRef.current);
      }

      if (nowMs - lastSaveMs >= 1000) {
        lastSaveMs = nowMs;
        persistNow();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    window.addEventListener('beforeunload', persistNow);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('beforeunload', persistNow);
      window.cancelAnimationFrame(rafId);
      persistNow();
    };
  }, []);

  const rateDecimals = getAccumulatorDecimals(portfolio.totalPerSecondIDR);
  const divDecimals = getAccumulatorDecimals(portfolio.dividendPerSecondIDR);
  const salDecimals = getAccumulatorDecimals(portfolio.salaryPerSecondIDR);
  const isMinting = portfolio.totalPerSecondIDR > 0;
  const isLight = theme === 'light';
  const totalEntities = portfolio.machineCount + portfolio.jobCount;
  const pnlPositive = portfolio.totalUnrealizedPnlIDR > 0.005;
  const pnlNegative = portfolio.totalUnrealizedPnlIDR < -0.005;

  return (
    <header
      aria-label="StockMint portfolio telemetry"
      className="pointer-events-none fixed inset-x-0 top-0 z-30 p-3 sm:p-4"
    >
      <div
        className={`pointer-events-auto mx-auto flex max-w-7xl flex-col gap-3 rounded-2xl border px-4 py-3 shadow-2xl backdrop-blur-md transition-colors ${
          isLight
            ? 'border-slate-200/90 bg-white/85 text-slate-900 shadow-slate-300/50'
            : 'border-zinc-800/90 bg-zinc-950/85 text-zinc-100 shadow-black/50'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Brand & Factory Tier Status */}
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl border shadow-inner ${
                isLight
                  ? 'border-emerald-600/25 bg-emerald-500/10 text-emerald-700'
                  : 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
              }`}
            >
              <span className="font-mono text-sm font-bold tracking-tight">
                SM
              </span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1
                  className={`text-sm font-semibold tracking-tight sm:text-base ${
                    isLight ? 'text-slate-900' : 'text-zinc-50'
                  }`}
                >
                  StockMint 3D
                </h1>
                <span
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    borderColor: `${portfolio.highestTier.accent}77`,
                    backgroundColor: isLight
                      ? `${portfolio.highestTier.color}1A`
                      : `${portfolio.highestTier.color}26`,
                    color: isLight
                      ? portfolio.highestTier.color
                      : portfolio.highestTier.accent,
                  }}
                >
                  Lv.{portfolio.highestTier.level} {portfolio.highestTier.name}
                </span>
              </div>
              <p
                className={`text-xs ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                {portfolio.machineCount}{' '}
                {portfolio.machineCount === 1 ? 'machine' : 'machines'} ·{' '}
                {portfolio.jobCount}{' '}
                {portfolio.jobCount === 1 ? 'miner' : 'miners'} · Daily sync:{' '}
                <span className={isLight ? 'text-slate-700' : 'text-zinc-300'}>
                  {formatSyncTimestamp(lastSyncedAt)}
                </span>
              </p>
            </div>
          </div>

          {/* Action Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleTheme(isLight ? 'dark' : 'light')}
              aria-label={
                isLight ? 'Switch to dark theme' : 'Switch to light theme'
              }
              title={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-emerald-500/50 ${
                isLight
                  ? 'border-slate-300 bg-slate-100 text-slate-700 hover:border-slate-400 hover:bg-slate-200'
                  : 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200 hover:border-zinc-500 hover:bg-zinc-800'
              }`}
            >
              {isLight ? '☾ Dark' : '☀ Light'}
            </button>

            <button
              type="button"
              onClick={onSyncQuotes}
              disabled={isSyncing}
              title={syncError ?? 'Fetch latest 24h cached daily quotes'}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-emerald-400/60 ${
                isLight
                  ? 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50'
                  : 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200 hover:border-zinc-500 hover:bg-zinc-800'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isSyncing
                    ? 'animate-ping bg-amber-500'
                    : syncError
                      ? 'bg-rose-500'
                      : 'bg-emerald-500'
                }`}
              />
              {isSyncing ? 'Syncing…' : 'Sync Daily'}
            </button>

            <button
              type="button"
              onClick={onOpenAdd}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-emerald-400/70 ${
                isLight
                  ? 'border-emerald-600/35 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              }`}
            >
              <span>+ Add Stock</span>
            </button>

            <button
              type="button"
              onClick={onOpenAddJob}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-amber-400/70 ${
                isLight
                  ? 'border-amber-500/45 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  : 'border-amber-500/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
              }`}
            >
              <span>+ Add Job</span>
            </button>

            <button
              type="button"
              onClick={onOpenHoldings}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-emerald-400/70 ${
                isLight
                  ? 'border-emerald-600/40 bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'border-emerald-500/50 bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/30'
              }`}
            >
              <span>Floor</span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                  isLight
                    ? 'bg-white/25 text-white'
                    : 'bg-emerald-400/20 text-emerald-200'
                }`}
              >
                {totalEntities}
              </span>
            </button>
          </div>
        </div>

        {/* Metrics Telemetry Row */}
        <div
          className={`grid grid-cols-2 gap-2 border-t pt-2.5 sm:grid-cols-3 lg:grid-cols-5 ${
            isLight ? 'border-slate-200/80' : 'border-zinc-800/80'
          }`}
        >
          {/* Total Equity */}
          <div
            className={`rounded-xl border px-2.5 py-1.5 sm:px-3 sm:py-2 ${
              isLight
                ? 'border-slate-200 bg-slate-50/90'
                : 'border-zinc-800/70 bg-zinc-900/60'
            }`}
          >
            <div
              className={`text-[10px] font-medium uppercase tracking-wider sm:text-[11px] ${
                isLight ? 'text-slate-500' : 'text-zinc-400'
              }`}
            >
              Total Equity (IDR)
            </div>
            <div
              className={`mt-0.5 truncate font-mono text-sm font-semibold tabular-nums sm:text-base ${
                isLight ? 'text-slate-900' : 'text-zinc-50'
              }`}
            >
              {formatIDR(portfolio.totalEquityIDR)}
            </div>
            <div
              className={`truncate font-mono text-[10px] tabular-nums ${
                isLight ? 'text-slate-500' : 'text-zinc-400'
              }`}
            >
              Cost: {formatIDR(portfolio.totalCostBasisIDR, { compact: true })}
            </div>
          </div>

          {/* Total Unrealized P&L (IDR & %) */}
          <div
            className={`rounded-xl border px-2.5 py-1.5 sm:px-3 sm:py-2 ${
              pnlPositive
                ? isLight
                  ? 'border-emerald-200 bg-emerald-50/70'
                  : 'border-emerald-500/25 bg-zinc-900/60'
                : pnlNegative
                  ? isLight
                    ? 'border-rose-200 bg-rose-50/70'
                    : 'border-rose-500/25 bg-zinc-900/60'
                  : isLight
                    ? 'border-slate-200 bg-slate-50/90'
                    : 'border-zinc-800/70 bg-zinc-900/60'
            }`}
          >
            <div
              className={`flex items-center justify-between gap-1.5 text-[10px] font-medium uppercase tracking-wider sm:text-[11px] ${
                isLight ? 'text-slate-500' : 'text-zinc-400'
              }`}
            >
              <span className="truncate">Total P&amp;L</span>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                  pnlPositive
                    ? isLight
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-emerald-500/20 text-emerald-300'
                    : pnlNegative
                      ? isLight
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-rose-500/20 text-rose-300'
                      : isLight
                        ? 'bg-slate-200 text-slate-600'
                        : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {formatSignedPct(portfolio.totalUnrealizedPnlPct)}
              </span>
            </div>
            <div
              className={`mt-0.5 truncate font-mono text-sm font-semibold tabular-nums sm:text-base ${
                pnlPositive
                  ? isLight
                    ? 'text-emerald-700'
                    : 'text-emerald-300'
                  : pnlNegative
                    ? isLight
                      ? 'text-rose-600'
                      : 'text-rose-300'
                    : isLight
                      ? 'text-slate-900'
                      : 'text-zinc-50'
              }`}
            >
              {formatSignedIDR(portfolio.totalUnrealizedPnlIDR)}
            </div>
            <div
              className={`truncate text-[10px] ${
                isLight ? 'text-slate-500' : 'text-zinc-400'
              }`}
            >
              Market vs. Avg Buy
            </div>
          </div>

          {/* Passive Dividend Yield */}
          <div
            className={`rounded-xl border px-2.5 py-1.5 sm:px-3 sm:py-2 ${
              isLight
                ? 'border-slate-200 bg-slate-50/90'
                : 'border-zinc-800/70 bg-zinc-900/60'
            }`}
          >
            <div
              className={`flex items-center justify-between gap-1.5 text-[10px] font-medium uppercase tracking-wider sm:text-[11px] ${
                isLight ? 'text-slate-500' : 'text-zinc-400'
              }`}
            >
              <span className="truncate">Passive Dividend</span>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                  isLight
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-zinc-800 text-emerald-300'
                }`}
              >
                {portfolio.weightedYieldPct.toFixed(2)}%
              </span>
            </div>
            <div
              className={`mt-0.5 truncate font-mono text-sm font-semibold tabular-nums sm:text-base ${
                isLight ? 'text-slate-900' : 'text-zinc-50'
              }`}
            >
              {formatIDR(portfolio.totalAnnualDividendIDR)}
              <span
                className={`ml-1 text-xs font-normal ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                /yr
              </span>
            </div>
            <div
              className={`font-mono text-[10px] tabular-nums ${
                isLight ? 'text-emerald-700' : 'text-emerald-300/80'
              }`}
            >
              +{formatIDR(portfolio.dividendPerSecondIDR, { decimals: divDecimals })}/s
            </div>
          </div>

          {/* Active Annual Salary (Jobs / Miners) with Min/Mid/Max View Switcher */}
          <div
            className={`rounded-xl border px-2.5 py-1.5 sm:px-3 sm:py-2 ${
              isLight
                ? 'border-amber-200/80 bg-amber-50/60'
                : 'border-amber-500/20 bg-zinc-900/60'
            }`}
          >
            <div
              className={`flex items-center justify-between gap-1 text-[10px] font-medium uppercase tracking-wider sm:text-[11px] ${
                isLight ? 'text-amber-800' : 'text-amber-300/90'
              }`}
            >
              <span className="truncate">Annual Salary</span>
              <div
                className={`inline-flex shrink-0 rounded p-0.5 font-mono text-[9px] ${
                  isLight ? 'bg-amber-100/80' : 'bg-zinc-800/90'
                }`}
                role="group"
                aria-label="Salary range basis"
              >
                {(['min', 'mid', 'max'] as const).map((b) => {
                  const active = portfolio.salaryBasis === b;
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => onChangeSalaryBasis(b)}
                      className={`rounded px-1 py-0.5 uppercase transition ${
                        active
                          ? 'bg-amber-500 font-bold text-zinc-950'
                          : isLight
                            ? 'text-amber-800/75 hover:text-amber-950'
                            : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {b}
                    </button>
                  );
                })}
              </div>
            </div>
            <div
              className={`mt-0.5 truncate font-mono text-sm font-semibold tabular-nums sm:text-base ${
                isLight ? 'text-slate-900' : 'text-zinc-50'
              }`}
            >
              {formatIDR(portfolio.totalAnnualSalaryIDR)}
              <span
                className={`ml-1 text-xs font-normal ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                /yr
              </span>
            </div>
            <div
              className={`font-mono text-[10px] tabular-nums ${
                isLight ? 'text-amber-700' : 'text-amber-300/80'
              }`}
            >
              +{formatIDR(portfolio.salaryPerSecondIDR, { decimals: salDecimals })}/s
            </div>
          </div>

          {/* Combined Live Accumulating IDR/s Counter */}
          <div
            className={`col-span-2 rounded-xl border px-2.5 py-1.5 sm:col-span-2 sm:px-3 sm:py-2 lg:col-span-1 ${
              isLight
                ? 'border-emerald-300/80 bg-emerald-50/90'
                : 'border-emerald-500/25 bg-emerald-950/25'
            }`}
          >
            <div
              className={`flex items-center justify-between gap-2 text-[10px] font-medium uppercase tracking-wider sm:text-[11px] ${
                isLight ? 'text-emerald-800' : 'text-emerald-300/90'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    isMinting
                      ? 'animate-pulse bg-emerald-500'
                      : isLight
                        ? 'bg-slate-400'
                        : 'bg-zinc-600'
                  }`}
                />
                <span className="truncate">Combined Flow</span>
              </span>
              {accumulatedIDR > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    accRef.current = 0;
                    setAccumulatedIDR(0);
                    setOfflineNote(null);
                    writeSavedMintedState(0, Date.now());
                  }}
                  className={`text-[10px] font-normal normal-case underline-offset-2 hover:underline ${
                    isLight
                      ? 'text-emerald-700/80 hover:text-emerald-900'
                      : 'text-emerald-300/70 hover:text-emerald-200'
                  }`}
                >
                  Reset
                </button>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2">
              <span
                className={`font-mono text-sm font-semibold tabular-nums sm:text-base ${
                  isLight ? 'text-emerald-700' : 'text-emerald-300'
                }`}
              >
                +{formatIDR(accumulatedIDR, { decimals: rateDecimals })}
              </span>
              <span
                className={`font-mono text-xs tabular-nums ${
                  isLight ? 'text-emerald-700/80' : 'text-emerald-200/80'
                }`}
              >
                {formatIDR(portfolio.totalPerSecondIDR, { decimals: rateDecimals })}/s
              </span>
            </div>
            {offlineNote && (
              <p
                className={`mt-0.5 text-[10px] font-medium ${
                  isLight ? 'text-emerald-700/85' : 'text-emerald-300/85'
                }`}
              >
                Earned while away: {offlineNote}
              </p>
            )}
          </div>
        </div>

        {syncError && (
          <p
            role="status"
            className={`rounded-lg border px-3 py-1.5 text-xs ${
              isLight
                ? 'border-rose-300 bg-rose-50 text-rose-700'
                : 'border-rose-500/30 bg-rose-950/40 text-rose-200'
            }`}
          >
            Daily sync note: {syncError}
          </p>
        )}
      </div>
    </header>
  );
}
