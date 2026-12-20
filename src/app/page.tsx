'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddHoldingModal } from '@/components/AddHoldingModal';
import { AddJobModal } from '@/components/AddJobModal';
import type { SelectedEntity } from '@/components/FactoryScene';
import { HoldingsDrawer } from '@/components/HoldingsDrawer';
import { HudBar, MINTED_STORAGE_KEY } from '@/components/HudBar';
import { JobManageModal } from '@/components/JobManageModal';
import { MachineManageModal } from '@/components/MachineManageModal';
import { getLevelProgress } from '@/lib/levels';
import {
  addHolding,
  addJob,
  addSharesToHolding,
  createEmptyState,
  deleteHolding,
  deleteJob,
  loadState,
  mergeQuotesCache,
  removeQuoteFromCache,
  resetStorage,
  setSalaryBasisPreference,
  setThemePreference,
  updateHolding,
  updateHoldingPosition,
  updateJob,
  updateJobPosition,
  type NewHoldingInput,
  type NewJobInput,
  type UpdateHoldingInput,
  type UpdateJobInput,
} from '@/lib/storage';
import type {
  DailyQuoteDTO,
  LocalStorageState,
  Position3D,
  SalaryBasis,
  ThemeMode,
} from '@/lib/types';
import {
  calculatePortfolioMetrics,
  formatIDR,
  formatSignedIDR,
  formatSignedPct,
  normalizeTicker,
} from '@/lib/yield-math';

const FactoryScene = dynamic(
  () => import('@/components/FactoryScene').then((mod) => mod.FactoryScene),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-zinc-950 text-xs font-mono text-zinc-500">
        Initializing 3D Minting Floor…
      </div>
    ),
  }
);

const CLIENT_TTL_MS = 24 * 60 * 60 * 1000;

export default function HomePage() {
  const [state, setState] = useState<LocalStorageState>(() =>
    createEmptyState()
  );
  const [hydrated, setHydrated] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isAddJobModalOpen, setIsAddJobModalOpen] = useState(false);
  const [catalogQuotes, setCatalogQuotes] = useState<DailyQuoteDTO[]>([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [selectedEntity, setSelectedEntity] = useState<SelectedEntity>(null);
  const [managingHoldingId, setManagingHoldingId] = useState<string | null>(
    null
  );
  const [managingJobId, setManagingJobId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [resetCounter, setResetCounter] = useState(0);
  const syncedSymbolsRef = useRef<Set<string>>(new Set());
  const syncInFlightRef = useRef(false);

  // Hydrate from browser localStorage; start brand-new users with an empty factory (0 entities)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const initial = loadState();
      for (const [sym, q] of Object.entries(initial.quotesCache)) {
        if (q.source !== 'fallback') {
          syncedSymbolsRef.current.add(sym);
        }
      }
      setState(initial);
      setHydrated(true);
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  const salaryBasis: SalaryBasis = state.salaryBasis ?? 'mid';

  const portfolio = useMemo(
    () =>
      calculatePortfolioMetrics(state.holdings, state.quotesCache, {
        jobs: state.jobs,
        salaryBasis,
      }),
    [state.holdings, state.quotesCache, state.jobs, salaryBasis]
  );

  const selectedHoldingMetric = useMemo(
    () =>
      selectedEntity?.kind === 'holding'
        ? portfolio.holdings.find((m) => m.holding.id === selectedEntity.id) ??
          null
        : null,
    [portfolio.holdings, selectedEntity]
  );

  const selectedJobMetric = useMemo(
    () =>
      selectedEntity?.kind === 'job'
        ? portfolio.jobs.find((m) => m.job.id === selectedEntity.id) ?? null
        : null,
    [portfolio.jobs, selectedEntity]
  );

  const managedHoldingMetric = useMemo(
    () =>
      managingHoldingId
        ? portfolio.holdings.find((m) => m.holding.id === managingHoldingId) ??
          null
        : null,
    [portfolio.holdings, managingHoldingId]
  );

  const managedJobMetric = useMemo(
    () =>
      managingJobId
        ? portfolio.jobs.find((m) => m.job.id === managingJobId) ?? null
        : null,
    [portfolio.jobs, managingJobId]
  );

  const syncQuotesForSymbols = useCallback(
    async (symbols: readonly string[]) => {
      if (symbols.length === 0 || syncInFlightRef.current) {
        return;
      }

      syncInFlightRef.current = true;
      setIsSyncing(true);
      setSyncError(null);

      try {
        const query = encodeURIComponent(symbols.join(','));
        const res = await fetch(`/api/quotes?symbols=${query}`, {
          method: 'GET',
        });

        if (!res.ok) {
          throw new Error(`Quote sync returned HTTP ${res.status}`);
        }

        const payload = (await res.json()) as {
          items?: DailyQuoteDTO[];
          meta?: { respondedAt?: string };
        };

        if (Array.isArray(payload.items)) {
          for (const item of payload.items) {
            syncedSymbolsRef.current.add(item.symbol);
          }
          const next = mergeQuotesCache(
            payload.items,
            payload.meta?.respondedAt ?? new Date().toISOString()
          );
          setState(next);
        }
      } catch (err) {
        setSyncError(
          err instanceof Error
            ? err.message
            : 'Offline mode — using cached quotes.'
        );
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    []
  );

  // Once-daily client sync guard
  useEffect(() => {
    if (!hydrated || state.holdings.length === 0) {
      return;
    }

    const allSymbols = Array.from(
      new Set(
        state.holdings
          .map((h) => normalizeTicker(h.ticker, h.market))
          .filter(Boolean)
      )
    );

    const lastSyncMs = state.lastSyncedAt
      ? new Date(state.lastSyncedAt).getTime()
      : 0;
    const isDailyStale =
      !Number.isFinite(lastSyncMs) || Date.now() - lastSyncMs >= CLIENT_TTL_MS;

    const missingOrFallbackSymbols = allSymbols.filter((sym) => {
      if (syncedSymbolsRef.current.has(sym)) {
        return false;
      }
      const cached = state.quotesCache[sym];
      return !cached || cached.source === 'fallback';
    });

    if (isDailyStale && allSymbols.length > 0) {
      for (const sym of allSymbols) {
        syncedSymbolsRef.current.add(sym);
      }
      const timer = window.setTimeout(() => {
        void syncQuotesForSymbols(allSymbols);
      }, 0);
      return () => window.clearTimeout(timer);
    } else if (missingOrFallbackSymbols.length > 0) {
      for (const sym of missingOrFallbackSymbols) {
        syncedSymbolsRef.current.add(sym);
      }
      const timer = window.setTimeout(() => {
        void syncQuotesForSymbols(missingOrFallbackSymbols);
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [
    hydrated,
    state.holdings,
    state.lastSyncedAt,
    state.quotesCache,
    syncQuotesForSymbols,
  ]);

  const handleManualSync = () => {
    const allSymbols = Array.from(
      new Set(
        state.holdings
          .map((h) => normalizeTicker(h.ticker, h.market))
          .filter(Boolean)
      )
    );
    if (allSymbols.length === 0) {
      setSyncError('Add at least one stock holding before syncing quotes.');
      return;
    }
    void syncQuotesForSymbols(allSymbols);
  };

  const theme: ThemeMode = state.theme === 'light' ? 'light' : 'dark';
  const isLight = theme === 'light';

  useEffect(() => {
    document.documentElement.classList.toggle('dark', !isLight);
    document.documentElement.style.colorScheme = isLight ? 'light' : 'dark';
  }, [isLight]);

  const handleToggleTheme = (nextTheme: ThemeMode) => {
    setState(setThemePreference(nextTheme));
  };

  const handleChangeSalaryBasis = (basis: SalaryBasis) => {
    setState(setSalaryBasisPreference(basis));
  };

  const loadCatalog = useCallback(async () => {
    setIsLoadingCatalog(true);
    try {
      const res = await fetch('/api/quotes?catalog=1', { method: 'GET' });
      if (!res.ok) {
        return;
      }
      const payload = (await res.json()) as { items?: DailyQuoteDTO[] };
      if (Array.isArray(payload.items)) {
        setCatalogQuotes(payload.items);
      }
    } catch {
      // Keep client-side quotesCache as fallback when offline
    } finally {
      setIsLoadingCatalog(false);
    }
  }, []);

  const handleOpenAdd = () => {
    setIsDrawerOpen(false);
    setManagingHoldingId(null);
    setManagingJobId(null);
    setIsAddJobModalOpen(false);
    setIsAddModalOpen(true);
    void loadCatalog();
  };

  const handleOpenAddJob = () => {
    setIsDrawerOpen(false);
    setManagingHoldingId(null);
    setManagingJobId(null);
    setIsAddModalOpen(false);
    setIsAddJobModalOpen(true);
  };

  const mergedCatalogQuotes = useMemo<DailyQuoteDTO[]>(() => {
    const bySymbol = new Map<string, DailyQuoteDTO>();
    for (const item of catalogQuotes) {
      bySymbol.set(item.symbol, item);
    }
    for (const item of Object.values(state.quotesCache)) {
      const existing = bySymbol.get(item.symbol);
      if (
        !existing ||
        item.source === 'live' ||
        existing.source === 'fallback'
      ) {
        bySymbol.set(item.symbol, item);
      }
    }
    return Array.from(bySymbol.values()).sort((a, b) =>
      a.symbol.localeCompare(b.symbol)
    );
  }, [catalogQuotes, state.quotesCache]);

  const handleDeleteCatalogQuote = useCallback(
    async (
      symbol: string,
      password: string
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      try {
        const res = await fetch('/api/quotes', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol, password }),
        });

        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          symbol?: string;
          error?: string;
        };

        if (!res.ok) {
          return {
            ok: false,
            error:
              payload.error ??
              `Failed to delete ${symbol} (HTTP ${res.status}).`,
          };
        }

        const removedSymbol = (payload.symbol ?? symbol).trim().toUpperCase();
        setCatalogQuotes((prev) =>
          prev.filter((item) => item.symbol !== removedSymbol)
        );
        syncedSymbolsRef.current.delete(removedSymbol);
        setState(removeQuoteFromCache(removedSymbol));
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error while deleting ticker.' };
      }
    },
    []
  );

  const handleAddHolding = (
    input: NewHoldingInput,
    selectedQuote?: DailyQuoteDTO | null
  ) => {
    const sanitizedInput: NewHoldingInput = {
      ticker: input.ticker,
      market: input.market,
      lots: input.lots,
      sharesPerLot: input.sharesPerLot,
      avgBuyPriceIDR: input.avgBuyPriceIDR,
      position3D: input.position3D,
    };
    if (selectedQuote) {
      mergeQuotesCache(
        [selectedQuote],
        state.lastSyncedAt ?? new Date().toISOString()
      );
    }
    const { state: next, holding } = addHolding(sanitizedInput);
    setState(next);
    setSelectedEntity({ kind: 'holding', id: holding.id });
    if (!selectedQuote) {
      const normalized = normalizeTicker(holding.ticker, holding.market);
      if (normalized) {
        syncedSymbolsRef.current.add(normalized);
        void syncQuotesForSymbols([normalized]);
      }
    }
  };

  const handleUpdateHolding = (id: string, patch: UpdateHoldingInput) => {
    const sanitizedPatch: UpdateHoldingInput = {
      ticker: patch.ticker,
      market: patch.market,
      lots: patch.lots,
      sharesPerLot: patch.sharesPerLot,
      avgBuyPriceIDR: patch.avgBuyPriceIDR,
      position3D: patch.position3D,
    };
    setState(updateHolding(id, sanitizedPatch));
  };

  const handleAddSharesToHolding = (
    id: string,
    addedLots: number,
    buyPriceIDR: number
  ) => {
    setState(addSharesToHolding(id, addedLots, buyPriceIDR));
  };

  const handleUpdateHoldingPosition = useCallback(
    (id: string, position: Position3D | null) => {
      setState(updateHoldingPosition(id, position));
    },
    []
  );

  const handleDeleteHolding = (id: string) => {
    const next = deleteHolding(id);
    setState(next);
    if (selectedEntity?.kind === 'holding' && selectedEntity.id === id) {
      setSelectedEntity(null);
    }
    if (managingHoldingId === id) {
      setManagingHoldingId(null);
    }
  };

  const handleAddJob = (input: NewJobInput) => {
    const { state: next, job } = addJob(input);
    setState(next);
    setSelectedEntity({ kind: 'job', id: job.id });
  };

  const handleUpdateJob = (id: string, patch: UpdateJobInput) => {
    setState(updateJob(id, patch));
  };

  const handleUpdateJobPosition = useCallback(
    (id: string, position: Position3D | null) => {
      setState(updateJobPosition(id, position));
    },
    []
  );

  const handleDeleteJob = (id: string) => {
    const next = deleteJob(id);
    setState(next);
    if (selectedEntity?.kind === 'job' && selectedEntity.id === id) {
      setSelectedEntity(null);
    }
    if (managingJobId === id) {
      setManagingJobId(null);
    }
  };

  const handleResetAll = () => {
    syncedSymbolsRef.current.clear();
    const next = resetStorage();
    try {
      window.localStorage.removeItem(MINTED_STORAGE_KEY);
    } catch {
      // Ignore storage errors on reset.
    }
    setResetCounter((prev) => prev + 1);
    setState(next);
    setSelectedEntity(null);
    setManagingHoldingId(null);
    setManagingJobId(null);
  };

  const selectedProgress = useMemo(
    () =>
      selectedHoldingMetric
        ? getLevelProgress(selectedHoldingMetric.equityIDR)
        : null,
    [selectedHoldingMetric]
  );

  const isFloorEmpty =
    portfolio.machineCount === 0 && portfolio.jobCount === 0;

  return (
    <main
      className={`relative h-dvh w-screen overflow-hidden select-none transition-colors ${
        isLight ? 'bg-slate-100' : 'bg-zinc-950'
      }`}
    >
      {/* Top Telemetry HUD */}
      <HudBar
        portfolio={portfolio}
        theme={theme}
        lastSyncedAt={state.lastSyncedAt}
        isSyncing={isSyncing}
        syncError={syncError}
        resetCounter={resetCounter}
        onToggleTheme={handleToggleTheme}
        onChangeSalaryBasis={handleChangeSalaryBasis}
        onSyncQuotes={handleManualSync}
        onOpenAdd={handleOpenAdd}
        onOpenAddJob={handleOpenAddJob}
        onOpenHoldings={() => setIsDrawerOpen(true)}
      />

      {/* Fullscreen 3D Minting & Mining Floor */}
      <div className="h-full w-full">
        <FactoryScene
          holdingsMetrics={portfolio.holdings}
          jobsMetrics={portfolio.jobs}
          selectedEntity={selectedEntity}
          theme={theme}
          onSelectEntity={setSelectedEntity}
          onUpdateHoldingPosition={handleUpdateHoldingPosition}
          onUpdateJobPosition={handleUpdateJobPosition}
        />
      </div>

      {/* Empty Factory Floor Onboarding Card */}
      {hydrated && isFloorEmpty && !isDrawerOpen && (
        <div className="pointer-events-none fixed inset-x-0 bottom-8 z-20 flex justify-center px-4">
          <div
            className={`pointer-events-auto max-w-md rounded-2xl border p-5 text-center shadow-2xl backdrop-blur-md ${
              isLight
                ? 'border-slate-200 bg-white/90 text-slate-900'
                : 'border-zinc-800 bg-zinc-950/90 text-zinc-100'
            }`}
          >
            <h2 className="text-sm font-semibold">Your 3D Floor Is Empty</h2>
            <p
              className={`mt-1 text-xs ${
                isLight ? 'text-slate-600' : 'text-zinc-400'
              }`}
            >
              Add a stock holding to spawn a 3D dividend machine, or add your
              monthly salary range to spawn a 3D rock-mining worker.
            </p>
            <div className="mt-3.5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={handleOpenAdd}
                className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                + Add Stock Machine
              </button>
              <button
                type="button"
                onClick={handleOpenAddJob}
                className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                + Add Job Miner
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Selected Machine Inspector Card */}
      {selectedHoldingMetric && selectedProgress && (
        <section
          aria-label="Selected machine inspector"
          className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex justify-center px-3 sm:px-4"
        >
          <div
            className={`pointer-events-auto w-full max-w-xl rounded-2xl border px-4 py-3 shadow-2xl backdrop-blur-md ${
              isLight
                ? 'border-slate-200/90 bg-white/90 text-slate-900'
                : 'border-zinc-800/90 bg-zinc-950/90 text-zinc-100'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`font-mono text-sm font-bold ${
                    isLight ? 'text-slate-900' : 'text-zinc-50'
                  }`}
                >
                  {selectedHoldingMetric.holding.ticker}
                </span>
                <span
                  className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    borderColor: `${selectedHoldingMetric.tier.accent}77`,
                    backgroundColor: isLight
                      ? `${selectedHoldingMetric.tier.color}1A`
                      : `${selectedHoldingMetric.tier.color}30`,
                    color: isLight
                      ? selectedHoldingMetric.tier.color
                      : selectedHoldingMetric.tier.accent,
                  }}
                >
                  Lv.{selectedHoldingMetric.tier.level}{' '}
                  {selectedHoldingMetric.tier.name}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                    isLight
                      ? 'bg-slate-200 text-slate-700'
                      : 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {selectedHoldingMetric.priceSource}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsDrawerOpen(false);
                    setManagingJobId(null);
                    setManagingHoldingId(selectedHoldingMetric.holding.id);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    isLight
                      ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-500'
                  }`}
                >
                  Manage
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedEntity(null)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    isLight
                      ? 'border-emerald-600/30 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  }`}
                >
                  Overview Camera
                </button>
              </div>
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs tabular-nums sm:grid-cols-4">
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Position Equity
                </span>
                <span
                  className={`font-semibold ${
                    isLight ? 'text-slate-900' : 'text-zinc-100'
                  }`}
                >
                  {formatIDR(selectedHoldingMetric.equityIDR, { compact: true })}
                </span>
              </div>
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  P&amp;L ({formatSignedPct(selectedHoldingMetric.unrealizedPnlPct)})
                </span>
                <span
                  className={`font-semibold ${
                    selectedHoldingMetric.unrealizedPnlIDR > 0.005
                      ? isLight
                        ? 'text-emerald-700'
                        : 'text-emerald-300'
                      : selectedHoldingMetric.unrealizedPnlIDR < -0.005
                        ? isLight
                          ? 'text-rose-600'
                          : 'text-rose-300'
                        : isLight
                          ? 'text-slate-900'
                          : 'text-zinc-100'
                  }`}
                >
                  {formatSignedIDR(selectedHoldingMetric.unrealizedPnlIDR, {
                    compact: true,
                  })}
                </span>
              </div>
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Yield ({selectedHoldingMetric.effectiveYieldPct.toFixed(2)}%)
                </span>
                <span
                  className={`font-semibold ${
                    isLight ? 'text-emerald-700' : 'text-emerald-300'
                  }`}
                >
                  {formatIDR(selectedHoldingMetric.annualDividendIDR, {
                    compact: true,
                  })}
                  /yr
                </span>
              </div>
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Mint Rate
                </span>
                <span
                  className={`font-semibold ${
                    isLight ? 'text-emerald-700' : 'text-emerald-200'
                  }`}
                >
                  +{formatIDR(selectedHoldingMetric.perSecondIDR, {
                    decimals: selectedHoldingMetric.perSecondIDR < 0.01 ? 4 : 2,
                  })}
                  /s
                </span>
              </div>
            </div>

            <div className="mt-2.5">
              <div
                className={`flex flex-wrap items-center justify-between gap-1 text-[10px] ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                <span>
                  {selectedHoldingMetric.shares.toLocaleString('id-ID')} sh ·
                  Avg {formatIDR(selectedHoldingMetric.avgBuyPriceIDR)} · Mkt{' '}
                  {formatIDR(selectedHoldingMetric.effectivePriceIDR)}
                </span>
                <span>
                  {selectedProgress.next
                    ? `${formatIDR(selectedProgress.remainingIDR, {
                        compact: true,
                      })} to Lv.${selectedProgress.next.level} ${
                        selectedProgress.next.name
                      }`
                    : 'Max Tier Reached'}
                </span>
              </div>
              <div
                className={`mt-1 h-1.5 w-full overflow-hidden rounded-full ${
                  isLight ? 'bg-slate-200' : 'bg-zinc-800'
                }`}
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${selectedProgress.progressPct.toFixed(1)}%`,
                    backgroundColor: selectedHoldingMetric.tier.accent,
                  }}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Selected Rock Miner Inspector Card */}
      {selectedJobMetric && (
        <section
          aria-label="Selected job miner inspector"
          className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex justify-center px-3 sm:px-4"
        >
          <div
            className={`pointer-events-auto w-full max-w-lg rounded-2xl border px-4 py-3 shadow-2xl backdrop-blur-md ${
              isLight
                ? 'border-slate-200/90 bg-white/90 text-slate-900'
                : 'border-zinc-800/90 bg-zinc-950/90 text-zinc-100'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`text-sm font-bold ${
                    isLight ? 'text-slate-900' : 'text-zinc-50'
                  }`}
                >
                  {selectedJobMetric.job.title}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                    isLight
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-amber-500/20 text-amber-200'
                  }`}
                >
                  {selectedJobMetric.basis} basis
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsDrawerOpen(false);
                    setManagingHoldingId(null);
                    setManagingJobId(selectedJobMetric.job.id);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    isLight
                      ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-500'
                  }`}
                >
                  Manage
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedEntity(null)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    isLight
                      ? 'border-amber-600/30 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  }`}
                >
                  Overview Camera
                </button>
              </div>
            </div>

            <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Monthly ({selectedJobMetric.basis.toUpperCase()})
                </span>
                <span
                  className={`font-semibold ${
                    isLight ? 'text-slate-900' : 'text-zinc-100'
                  }`}
                >
                  {formatIDR(selectedJobMetric.monthlySalaryIDR, {
                    compact: true,
                  })}
                </span>
              </div>
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Annual Salary
                </span>
                <span
                  className={`font-semibold ${
                    isLight ? 'text-amber-700' : 'text-amber-300'
                  }`}
                >
                  {formatIDR(selectedJobMetric.annualSalaryIDR, {
                    compact: true,
                  })}
                  /yr
                </span>
              </div>
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Mining Drip
                </span>
                <span
                  className={`font-semibold ${
                    isLight ? 'text-amber-700' : 'text-amber-200'
                  }`}
                >
                  +{formatIDR(selectedJobMetric.perSecondIDR, {
                    decimals: selectedJobMetric.perSecondIDR < 0.01 ? 4 : 2,
                  })}
                  /s
                </span>
              </div>
            </div>

            <div
              className={`mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                isLight ? 'text-slate-500' : 'text-zinc-400'
              }`}
            >
              <span className="font-mono tabular-nums">
                Range: {formatIDR(selectedJobMetric.minSalaryIDR, { compact: true })}{' '}
                – {formatIDR(selectedJobMetric.maxSalaryIDR, { compact: true })}/mo
              </span>
              <span>Drag miner across 3D floor to reposition</span>
            </div>
          </div>
        </section>
      )}

      {/* Dedicated Per-Machine Manage Modal (strictly isolated by holding.id, Real Mode Only) */}
      {managedHoldingMetric && (
        <MachineManageModal
          key={managedHoldingMetric.holding.id}
          metric={managedHoldingMetric}
          theme={theme}
          onClose={() => setManagingHoldingId(null)}
          onUpdateHolding={handleUpdateHolding}
          onAddShares={handleAddSharesToHolding}
          onResetPosition={(id) => handleUpdateHoldingPosition(id, null)}
          onDeleteHolding={handleDeleteHolding}
        />
      )}

      {/* Dedicated Per-Job Miner Manage Modal (strictly isolated by job.id) */}
      {managedJobMetric && (
        <JobManageModal
          key={managedJobMetric.job.id}
          metric={managedJobMetric}
          salaryBasis={salaryBasis}
          theme={theme}
          onClose={() => setManagingJobId(null)}
          onChangeSalaryBasis={handleChangeSalaryBasis}
          onUpdateJob={handleUpdateJob}
          onResetPosition={(id) => handleUpdateJobPosition(id, null)}
          onDeleteJob={handleDeleteJob}
        />
      )}

      {/* Dedicated Add Holding Modal (picks strictly from daily API quotes) */}
      <AddHoldingModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        catalogQuotes={mergedCatalogQuotes}
        isLoadingCatalog={isLoadingCatalog}
        theme={theme}
        onAddHolding={handleAddHolding}
        onDeleteCatalogQuote={handleDeleteCatalogQuote}
      />

      {/* Dedicated Add Job Modal (spawns procedural 3D Rock Miner) */}
      <AddJobModal
        isOpen={isAddJobModalOpen}
        onClose={() => setIsAddJobModalOpen(false)}
        theme={theme}
        onAddJob={handleAddJob}
      />

      {/* Slide-over Floor Roster Drawer (Stock Machines + Job Miners) */}
      <HoldingsDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        holdingsMetrics={portfolio.holdings}
        jobsMetrics={portfolio.jobs}
        selectedEntity={selectedEntity}
        theme={theme}
        onSelectEntity={(entity) => {
          setSelectedEntity(entity);
          setIsDrawerOpen(false);
        }}
        onManageHolding={(id) => {
          setSelectedEntity({ kind: 'holding', id });
          setManagingJobId(null);
          setManagingHoldingId(id);
        }}
        onDeleteHolding={handleDeleteHolding}
        onManageJob={(id) => {
          setSelectedEntity({ kind: 'job', id });
          setManagingHoldingId(null);
          setManagingJobId(id);
        }}
        onDeleteJob={handleDeleteJob}
        onOpenAdd={handleOpenAdd}
        onOpenAddJob={handleOpenAddJob}
        onResetAll={handleResetAll}
      />
    </main>
  );
}
