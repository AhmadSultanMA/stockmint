'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddHoldingModal } from '@/components/AddHoldingModal';
import { HoldingsDrawer } from '@/components/HoldingsDrawer';
import { HudBar } from '@/components/HudBar';
import { MachineManageModal } from '@/components/MachineManageModal';
import { getLevelProgress } from '@/lib/levels';
import {
  STORAGE_KEY,
  addHolding,
  createEmptyState,
  deleteHolding,
  loadState,
  mergeQuotesCache,
  removeQuoteFromCache,
  resetStorage,
  seedDemoPortfolio,
  setDemoMode,
  setThemePreference,
  updateHolding,
  updateHoldingPosition,
  type NewHoldingInput,
  type UpdateHoldingInput,
} from '@/lib/storage';
import type {
  DailyQuoteDTO,
  LocalStorageState,
  Position3D,
  ThemeMode,
} from '@/lib/types';
import { calculatePortfolioMetrics, formatIDR, normalizeTicker } from '@/lib/yield-math';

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
  const [state, setState] = useState<LocalStorageState>(() => createEmptyState());
  const [hydrated, setHydrated] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [catalogQuotes, setCatalogQuotes] = useState<DailyQuoteDTO[]>([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [selectedHoldingId, setSelectedHoldingId] = useState<string | null>(null);
  const [managingHoldingId, setManagingHoldingId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncedSymbolsRef = useRef<Set<string>>(new Set());
  const syncInFlightRef = useRef(false);

  // Hydrate from browser localStorage; auto-seed demo portfolio on brand-new first visit
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const hasExistingKey =
        window.localStorage.getItem(STORAGE_KEY) !== null;

      const initial = hasExistingKey ? loadState() : seedDemoPortfolio();
      for (const [sym, q] of Object.entries(initial.quotesCache)) {
        // Only treat real live/cache quotes as already synced; fallback seeds should hydrate once
        if (q.source !== 'fallback') {
          syncedSymbolsRef.current.add(sym);
        }
      }
      setState(initial);
      setHydrated(true);
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  const portfolio = useMemo(
    () =>
      calculatePortfolioMetrics(state.holdings, state.quotesCache, {
        allowManualOverrides: state.demoMode,
      }),
    [state.holdings, state.quotesCache, state.demoMode]
  );

  const selectedMetric = useMemo(
    () =>
      selectedHoldingId
        ? portfolio.holdings.find((m) => m.holding.id === selectedHoldingId) ??
          null
        : null,
    [portfolio.holdings, selectedHoldingId]
  );

  const managedMetric = useMemo(
    () =>
      managingHoldingId
        ? portfolio.holdings.find((m) => m.holding.id === managingHoldingId) ??
          null
        : null,
    [portfolio.holdings, managingHoldingId]
  );

  const syncQuotesForSymbols = useCallback(async (symbols: readonly string[]) => {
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
          : 'Offline mode — using cached/manual quotes.'
      );
    } finally {
      syncInFlightRef.current = false;
      setIsSyncing(false);
    }
  }, []);

  // Once-daily client sync guard: fetch /api/quotes only when cache is >24h old
  // or when the user adds a ticker not yet present in localStorage quotesCache.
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
  }, [hydrated, state.holdings, state.lastSyncedAt, state.quotesCache, syncQuotesForSymbols]);

  const handleManualSync = () => {
    const allSymbols = Array.from(
      new Set(
        state.holdings
          .map((h) => normalizeTicker(h.ticker, h.market))
          .filter(Boolean)
      )
    );
    if (allSymbols.length === 0) {
      setSyncError('Add at least one holding before syncing quotes.');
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

  const handleToggleDemo = (enabled: boolean) => {
    setState(setDemoMode(enabled));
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
    setIsAddModalOpen(true);
    void loadCatalog();
  };

  // Merge server catalog with client quotesCache so live fetched quotes always win
  const mergedCatalogQuotes = useMemo<DailyQuoteDTO[]>(() => {
    const bySymbol = new Map<string, DailyQuoteDTO>();
    for (const item of catalogQuotes) {
      bySymbol.set(item.symbol, item);
    }
    for (const item of Object.values(state.quotesCache)) {
      const existing = bySymbol.get(item.symbol);
      if (!existing || item.source === 'live' || existing.source === 'fallback') {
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
            error: payload.error ?? `Failed to delete ${symbol} (HTTP ${res.status}).`,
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
    selectedQuote?: DailyQuoteDTO
  ) => {
    const sanitizedInput: NewHoldingInput = {
      ticker: input.ticker,
      market: input.market,
      lots: input.lots,
      sharesPerLot: input.sharesPerLot,
      position3D: input.position3D,
    };
    if (selectedQuote) {
      mergeQuotesCache([selectedQuote], state.lastSyncedAt ?? new Date().toISOString());
    }
    const { state: next, holding } = addHolding(sanitizedInput);
    setState(next);
    setSelectedHoldingId(holding.id);
  };

  const handleUpdateHolding = (id: string, patch: UpdateHoldingInput) => {
    const sanitizedPatch: UpdateHoldingInput = state.demoMode
      ? patch
      : {
          ticker: patch.ticker,
          market: patch.market,
          lots: patch.lots,
          sharesPerLot: patch.sharesPerLot,
          position3D: patch.position3D,
        };
    const next = updateHolding(id, sanitizedPatch);
    setState(next);
  };

  const handleUpdatePosition = useCallback(
    (id: string, position: Position3D | null) => {
      setState(updateHoldingPosition(id, position));
    },
    []
  );

  const handleDeleteHolding = (id: string) => {
    const next = deleteHolding(id);
    setState(next);
    if (selectedHoldingId === id) {
      setSelectedHoldingId(null);
    }
    if (managingHoldingId === id) {
      setManagingHoldingId(null);
    }
  };

  const handleSeedDemo = () => {
    const next = seedDemoPortfolio();
    setState(next);
    setSelectedHoldingId(null);
    setManagingHoldingId(null);
  };

  const handleResetAll = () => {
    syncedSymbolsRef.current.clear();
    const next = resetStorage();
    setState(next);
    setSelectedHoldingId(null);
    setManagingHoldingId(null);
  };

  const selectedProgress = useMemo(
    () => (selectedMetric ? getLevelProgress(selectedMetric.equityIDR) : null),
    [selectedMetric]
  );

  return (
    <main
      className={`relative h-dvh w-screen overflow-hidden select-none transition-colors ${
        isLight ? 'bg-slate-100' : 'bg-zinc-950'
      }`}
    >
      {/* Top Telemetry HUD */}
      <HudBar
        portfolio={portfolio}
        demoMode={state.demoMode}
        theme={theme}
        lastSyncedAt={state.lastSyncedAt}
        isSyncing={isSyncing}
        syncError={syncError}
        onToggleTheme={handleToggleTheme}
        onToggleDemo={handleToggleDemo}
        onSyncQuotes={handleManualSync}
        onOpenAdd={handleOpenAdd}
        onOpenHoldings={() => setIsDrawerOpen(true)}
      />

      {/* Fullscreen 3D Minting Factory */}
      <div className="h-full w-full">
        <FactoryScene
          holdingsMetrics={portfolio.holdings}
          selectedHoldingId={selectedHoldingId}
          theme={theme}
          onSelectHolding={setSelectedHoldingId}
          onUpdatePosition={handleUpdatePosition}
        />
      </div>

      {/* Empty Factory Floor Onboarding Card */}
      {hydrated && portfolio.machineCount === 0 && !isDrawerOpen && (
        <div className="pointer-events-none fixed inset-x-0 bottom-8 z-20 flex justify-center px-4">
          <div
            className={`pointer-events-auto max-w-md rounded-2xl border p-5 text-center shadow-2xl backdrop-blur-md ${
              isLight
                ? 'border-slate-200 bg-white/90 text-slate-900'
                : 'border-zinc-800 bg-zinc-950/90 text-zinc-100'
            }`}
          >
            <h2 className="text-sm font-semibold">
              Your Minting Floor Is Empty
            </h2>
            <p className={`mt-1 text-xs ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
              Add an IDX or US stock holding to spawn a leveled 3D dividend
              machine, or load the 5-machine demo factory.
            </p>
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleOpenAdd}
                className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                Add First Holding
              </button>
              <button
                type="button"
                onClick={handleSeedDemo}
                className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium ${
                  isLight
                    ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                    : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-500'
                }`}
              >
                Load Demo Factory
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Selected Machine Inspector Card (Click-to-Inspect) */}
      {selectedMetric && selectedProgress && (
        <section
          aria-label="Selected machine inspector"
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
                  className={`font-mono text-sm font-bold ${
                    isLight ? 'text-slate-900' : 'text-zinc-50'
                  }`}
                >
                  {selectedMetric.holding.ticker}
                </span>
                <span
                  className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    borderColor: `${selectedMetric.tier.accent}77`,
                    backgroundColor: isLight
                      ? `${selectedMetric.tier.color}1A`
                      : `${selectedMetric.tier.color}30`,
                    color: isLight
                      ? selectedMetric.tier.color
                      : selectedMetric.tier.accent,
                  }}
                >
                  Lv.{selectedMetric.tier.level} {selectedMetric.tier.name}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                    isLight
                      ? 'bg-slate-200 text-slate-700'
                      : 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {selectedMetric.priceSource}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsDrawerOpen(false);
                    setManagingHoldingId(selectedMetric.holding.id);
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
                  onClick={() => setSelectedHoldingId(null)}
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

            <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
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
                  {formatIDR(selectedMetric.equityIDR, { compact: true })}
                </span>
              </div>
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Annual Yield ({selectedMetric.effectiveYieldPct.toFixed(2)}%)
                </span>
                <span
                  className={`font-semibold ${
                    isLight ? 'text-emerald-700' : 'text-emerald-300'
                  }`}
                >
                  {formatIDR(selectedMetric.annualDividendIDR, { compact: true })}/yr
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
                  +{formatIDR(selectedMetric.perSecondIDR, {
                    decimals: selectedMetric.perSecondIDR < 0.01 ? 4 : 2,
                  })}
                  /s
                </span>
              </div>
            </div>

            {/* Tier Upgrade Progress Bar */}
            <div className="mt-2.5">
              <div
                className={`flex items-center justify-between text-[10px] ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                <span>
                  {selectedMetric.shares.toLocaleString('id-ID')} shares @{' '}
                  {formatIDR(selectedMetric.effectivePriceIDR)}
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
                    backgroundColor: selectedMetric.tier.accent,
                  }}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Dedicated Per-Machine Manage Modal (strictly isolated by holding.id) */}
      {managedMetric && (
        <MachineManageModal
          key={`${managedMetric.holding.id}-${state.demoMode ? 'demo' : 'real'}`}
          metric={managedMetric}
          demoMode={state.demoMode}
          theme={theme}
          onClose={() => setManagingHoldingId(null)}
          onUpdateHolding={handleUpdateHolding}
          onResetPosition={(id) => handleUpdatePosition(id, null)}
          onDeleteHolding={handleDeleteHolding}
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

      {/* Slide-over Holdings Management Drawer (list only) */}
      <HoldingsDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        holdingsMetrics={portfolio.holdings}
        selectedHoldingId={selectedHoldingId}
        theme={theme}
        onSelectHolding={(id) => {
          setSelectedHoldingId(id);
          setIsDrawerOpen(false);
        }}
        onManageHolding={(id) => {
          setSelectedHoldingId(id);
          setManagingHoldingId(id);
        }}
        onDeleteHolding={handleDeleteHolding}
        onOpenAdd={handleOpenAdd}
        onSeedDemo={handleSeedDemo}
        onResetAll={handleResetAll}
      />
    </main>
  );
}
