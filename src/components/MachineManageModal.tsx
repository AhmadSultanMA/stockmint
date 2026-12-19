'use client';

import { useEffect, useMemo, useState } from 'react';
import { getLevelProgress } from '@/lib/levels';
import type { UpdateHoldingInput } from '@/lib/storage';
import type { HoldingMetrics, ThemeMode } from '@/lib/types';
import { formatIDR } from '@/lib/yield-math';

export interface MachineManageModalProps {
  metric: HoldingMetrics;
  demoMode: boolean;
  theme: ThemeMode;
  onClose: () => void;
  onUpdateHolding: (holdingId: string, patch: UpdateHoldingInput) => void;
  onResetPosition: (holdingId: string) => void;
  onDeleteHolding: (holdingId: string) => void;
}

export function MachineManageModal({
  metric,
  demoMode,
  theme,
  onClose,
  onUpdateHolding,
  onResetPosition,
  onDeleteHolding,
}: MachineManageModalProps) {
  const { holding, quote, tier } = metric;
  const isLight = theme === 'light';
  const isIDX = holding.market === 'IDX';

  const [lotsInput, setLotsInput] = useState<string>(() =>
    String(holding.lots)
  );
  const [simPriceInput, setSimPriceInput] = useState<string>(() =>
    holding.manualPriceIDR !== undefined
      ? String(holding.manualPriceIDR)
      : quote
        ? String(quote.priceIDR)
        : ''
  );
  const [simYieldInput, setSimYieldInput] = useState<string>(() =>
    holding.manualYieldPct !== undefined
      ? String(holding.manualYieldPct)
      : quote
        ? String(quote.dividendYieldPct)
        : ''
  );
  const [validationNote, setValidationNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const progress = useMemo(
    () => getLevelProgress(metric.equityIDR),
    [metric.equityIDR]
  );

  const snapshotPriceIDR = quote?.priceIDR ?? 0;
  const snapshotYieldPct = quote?.dividendYieldPct ?? 0;

  const applyLotsValue = (raw: string) => {
    setLotsInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setValidationNote(
        isIDX ? 'Enter a valid non-negative lot count.' : 'Enter a valid non-negative share count.'
      );
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setValidationNote('Quantity must be a non-negative number.');
      return;
    }
    setValidationNote(null);
    onUpdateHolding(holding.id, { lots: parsed });
  };

  const adjustLotsBy = (delta: number) => {
    const base = Number.isFinite(Number(lotsInput)) ? Number(lotsInput) : holding.lots;
    const next = Math.max(0, Math.round((base + delta) * 10000) / 10000);
    setLotsInput(String(next));
    setValidationNote(null);
    onUpdateHolding(holding.id, { lots: next });
  };

  const applySimPrice = (raw: string) => {
    if (!demoMode) {
      return;
    }
    setSimPriceInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setValidationNote(null);
      onUpdateHolding(holding.id, { manualPriceIDR: null });
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setValidationNote('Simulated price (IDR) must be a non-negative number.');
      return;
    }
    setValidationNote(null);
    onUpdateHolding(holding.id, { manualPriceIDR: parsed });
  };

  const applySimYield = (raw: string) => {
    if (!demoMode) {
      return;
    }
    setSimYieldInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setValidationNote(null);
      onUpdateHolding(holding.id, { manualYieldPct: null });
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setValidationNote('Simulated dividend yield (%) must be a non-negative number.');
      return;
    }
    setValidationNote(null);
    onUpdateHolding(holding.id, { manualYieldPct: parsed });
  };

  const handleResetSimOverrides = () => {
    if (!demoMode) {
      return;
    }
    setSimPriceInput(quote ? String(quote.priceIDR) : '');
    setSimYieldInput(quote ? String(quote.dividendYieldPct) : '');
    setValidationNote(null);
    onUpdateHolding(holding.id, {
      manualPriceIDR: null,
      manualYieldPct: null,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Manage machine ${holding.ticker}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`w-full max-w-lg overflow-hidden rounded-2xl border shadow-2xl transition-colors ${
          isLight
            ? 'border-slate-200 bg-white text-slate-900'
            : 'border-zinc-800 bg-zinc-950 text-zinc-100'
        }`}
      >
        {/* Header — strictly isolated to holding.id */}
        <div
          className={`flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4 ${
            isLight ? 'border-slate-200' : 'border-zinc-800'
          }`}
        >
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-base font-bold tracking-tight">
                {holding.ticker}
              </h2>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                  isLight
                    ? 'bg-slate-200 text-slate-700'
                    : 'bg-zinc-800 text-zinc-300'
                }`}
              >
                {holding.market}
              </span>
              <span
                className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
                style={{
                  borderColor: `${tier.accent}77`,
                  backgroundColor: isLight
                    ? `${tier.color}1A`
                    : `${tier.color}33`,
                  color: isLight ? tier.color : tier.accent,
                }}
              >
                Lv.{tier.level} {tier.name}
              </span>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  demoMode
                    ? isLight
                      ? 'border-amber-400 bg-amber-100 text-amber-800'
                      : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                    : isLight
                      ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700'
                      : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {demoMode ? 'Demo Mode' : 'Real Mode'}
              </span>
            </div>
            <p
              className={`mt-1 font-mono text-[11px] ${
                isLight ? 'text-slate-500' : 'text-zinc-500'
              }`}
            >
              Machine ID: {holding.id}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close machine manager"
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-emerald-400/60 ${
              isLight
                ? 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600 hover:text-zinc-50'
            }`}
          >
            Close
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[75dvh] space-y-4 overflow-y-auto px-5 py-4">
          {/* Live Machine Output Telemetry */}
          <div
            className={`rounded-xl border p-3.5 ${
              isLight
                ? 'border-slate-200 bg-slate-50/90'
                : 'border-zinc-800/80 bg-zinc-900/60'
            }`}
          >
            <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Position Equity
                </span>
                <span className="text-sm font-semibold">
                  {formatIDR(metric.equityIDR, { compact: true })}
                </span>
              </div>
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Annual Dividend ({metric.effectiveYieldPct.toFixed(2)}%)
                </span>
                <span
                  className={`text-sm font-semibold ${
                    isLight ? 'text-emerald-700' : 'text-emerald-300'
                  }`}
                >
                  {formatIDR(metric.annualDividendIDR, { compact: true })}/yr
                </span>
              </div>
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Live Drip Rate
                </span>
                <span
                  className={`text-sm font-semibold ${
                    isLight ? 'text-emerald-700' : 'text-emerald-200'
                  }`}
                >
                  +{formatIDR(metric.perSecondIDR, {
                    decimals: metric.perSecondIDR < 0.01 ? 4 : 2,
                  })}
                  /s
                </span>
              </div>
            </div>

            <div className="mt-3">
              <div
                className={`flex items-center justify-between text-[11px] ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                <span className="font-mono tabular-nums">
                  {metric.shares.toLocaleString('id-ID')} shares @{' '}
                  {formatIDR(metric.effectivePriceIDR)}
                </span>
                <span>
                  {progress.next
                    ? `${formatIDR(progress.remainingIDR, {
                        compact: true,
                      })} to Lv.${progress.next.level} ${progress.next.name}`
                    : 'Max Sovereign Tier'}
                </span>
              </div>
              <div
                className={`mt-1.5 h-1.5 w-full overflow-hidden rounded-full ${
                  isLight ? 'bg-slate-200' : 'bg-zinc-800'
                }`}
              >
                <div
                  className="h-full rounded-full transition-all duration-200"
                  style={{
                    width: `${progress.progressPct.toFixed(1)}%`,
                    backgroundColor: tier.accent,
                  }}
                />
              </div>
            </div>
          </div>

          {/* Holding Quantity (Editable in BOTH Real & Demo Modes) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor={`manage-lots-${holding.id}`}
                className={`text-xs font-semibold ${
                  isLight ? 'text-slate-700' : 'text-zinc-200'
                }`}
              >
                {isIDX
                  ? `Holding Lots (1 lot = ${holding.sharesPerLot} shares)`
                  : 'Holding Shares'}
              </label>
              <span
                className={`font-mono text-xs tabular-nums ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                = {metric.shares.toLocaleString('id-ID')} shares
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => adjustLotsBy(-1)}
                className={`rounded-lg border px-3 py-2 font-mono text-xs font-semibold transition ${
                  isLight
                    ? 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-zinc-600'
                }`}
              >
                -1
              </button>
              <input
                id={`manage-lots-${holding.id}`}
                type="number"
                step="any"
                min="0"
                value={lotsInput}
                onChange={(e) => applyLotsValue(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-500 focus:outline-none ${
                  isLight
                    ? 'border-slate-300 bg-white text-slate-900'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-100'
                }`}
              />
              <button
                type="button"
                onClick={() => adjustLotsBy(1)}
                className={`rounded-lg border px-3 py-2 font-mono text-xs font-semibold transition ${
                  isLight
                    ? 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-zinc-600'
                }`}
              >
                +1
              </button>
              <button
                type="button"
                onClick={() => adjustLotsBy(10)}
                className={`rounded-lg border px-3 py-2 font-mono text-xs font-semibold transition ${
                  isLight
                    ? 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-zinc-600'
                }`}
              >
                +10
              </button>
            </div>
          </div>

          {/* Mode-Aware Market Price & Dividend Yield Section */}
          {!demoMode ? (
            /* REAL MODE: Price & Dividend Yield strictly read-only from daily quote snapshot */
            <div
              className={`space-y-2.5 rounded-xl border p-3.5 ${
                isLight
                  ? 'border-slate-200 bg-slate-50/70'
                  : 'border-zinc-800/80 bg-zinc-900/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-semibold ${
                    isLight ? 'text-slate-700' : 'text-zinc-300'
                  }`}
                >
                  Daily Quote Snapshot
                </span>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${
                    isLight
                      ? 'bg-slate-200 text-slate-600'
                      : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  Read-only · {quote ? quote.source : 'missing'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <span
                    className={`block text-[11px] font-medium ${
                      isLight ? 'text-slate-500' : 'text-zinc-400'
                    }`}
                  >
                    Market Price (IDR)
                  </span>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={formatIDR(snapshotPriceIDR)}
                    aria-label="Read-only market price in IDR"
                    className={`w-full cursor-not-allowed rounded-lg border px-3 py-2 font-mono text-sm tabular-nums opacity-80 ${
                      isLight
                        ? 'border-slate-200 bg-slate-100 text-slate-700'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                    }`}
                  />
                </div>

                <div className="space-y-1">
                  <span
                    className={`block text-[11px] font-medium ${
                      isLight ? 'text-slate-500' : 'text-zinc-400'
                    }`}
                  >
                    Dividend Yield (%)
                  </span>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={`${snapshotYieldPct.toFixed(2)}%`}
                    aria-label="Read-only dividend yield percentage"
                    className={`w-full cursor-not-allowed rounded-lg border px-3 py-2 font-mono text-sm tabular-nums opacity-80 ${
                      isLight
                        ? 'border-slate-200 bg-slate-100 text-slate-700'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                    }`}
                  />
                </div>
              </div>

              <p
                className={`text-[11px] leading-relaxed ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                In <strong>Real</strong> mode, price and yield are locked to the
                once-daily market snapshot. Toggle <strong>Demo: ON</strong> in
                the top bar to simulate custom price and yield scenarios.
              </p>
            </div>
          ) : (
            /* DEMO MODE: Simulated Price (IDR) & Dividend Yield (%) editable with live recalculation */
            <div
              className={`space-y-2.5 rounded-xl border p-3.5 ${
                isLight
                  ? 'border-amber-300/80 bg-amber-50/60'
                  : 'border-amber-500/25 bg-amber-950/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-semibold ${
                    isLight ? 'text-amber-900' : 'text-amber-200'
                  }`}
                >
                  Demo Simulation Overrides
                </span>
                {(holding.manualPriceIDR !== undefined ||
                  holding.manualYieldPct !== undefined) && (
                  <button
                    type="button"
                    onClick={handleResetSimOverrides}
                    className={`text-[11px] font-medium underline-offset-2 hover:underline ${
                      isLight ? 'text-amber-800' : 'text-amber-300'
                    }`}
                  >
                    Reset to Daily Quote
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span
                    className={`text-[11px] font-medium ${
                      isLight ? 'text-slate-600' : 'text-zinc-300'
                    }`}
                  >
                    Simulated Price (IDR)
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={simPriceInput}
                    onChange={(e) => applySimPrice(e.target.value)}
                    placeholder={
                      quote ? String(quote.priceIDR) : 'Enter simulated IDR'
                    }
                    className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-amber-500 focus:outline-none ${
                      isLight
                        ? 'border-amber-300 bg-white text-slate-900'
                        : 'border-zinc-700 bg-zinc-950 text-zinc-100'
                    }`}
                  />
                </label>

                <label className="block space-y-1">
                  <span
                    className={`text-[11px] font-medium ${
                      isLight ? 'text-slate-600' : 'text-zinc-300'
                    }`}
                  >
                    Simulated Yield (%)
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={simYieldInput}
                    onChange={(e) => applySimYield(e.target.value)}
                    placeholder={
                      quote ? String(quote.dividendYieldPct) : 'e.g. 5.5'
                    }
                    className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-amber-500 focus:outline-none ${
                      isLight
                        ? 'border-amber-300 bg-white text-slate-900'
                        : 'border-zinc-700 bg-zinc-950 text-zinc-100'
                    }`}
                  />
                </label>
              </div>

              <p
                className={`text-[11px] ${
                  isLight ? 'text-amber-800/80' : 'text-amber-200/75'
                }`}
              >
                Changes immediately update position equity, annual yield,
                per-second IDR drip, and 3D machine tier.
              </p>
            </div>
          )}

          {/* 3D Floor Coordinates Readout & Reset */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              isLight
                ? 'border-slate-200 bg-slate-50'
                : 'border-zinc-800/80 bg-zinc-900/40'
            }`}
          >
            <div>
              <span
                className={`font-medium ${
                  isLight ? 'text-slate-700' : 'text-zinc-300'
                }`}
              >
                Floor Placement:{' '}
              </span>
              <span
                className={`font-mono tabular-nums ${
                  isLight ? 'text-slate-600' : 'text-zinc-400'
                }`}
              >
                {holding.position3D
                  ? `X ${holding.position3D.x.toFixed(2)}, Z ${holding.position3D.z.toFixed(2)}`
                  : 'Auto Grid (drag machine in 3D to move)'}
              </span>
            </div>

            {holding.position3D && (
              <button
                type="button"
                onClick={() => onResetPosition(holding.id)}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                  isLight
                    ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500'
                }`}
              >
                Snap to Grid
              </button>
            )}
          </div>

          {validationNote && (
            <p
              role="alert"
              className={`rounded-lg border px-3 py-2 text-xs ${
                isLight
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
              }`}
            >
              {validationNote}
            </p>
          )}
        </div>

        {/* Footer */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3.5 ${
            isLight
              ? 'border-slate-200 bg-slate-50/90'
              : 'border-zinc-800 bg-zinc-950/90'
          }`}
        >
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                isLight
                  ? 'border-rose-300 bg-rose-50 text-rose-600 hover:bg-rose-100'
                  : 'border-rose-500/30 bg-rose-950/30 text-rose-300 hover:bg-rose-950/60'
              }`}
            >
              Delete Machine
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onDeleteHolding(holding.id);
                  onClose();
                }}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Confirm Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                  isLight
                    ? 'border-slate-300 text-slate-700'
                    : 'border-zinc-700 text-zinc-300'
                }`}
              >
                Cancel
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-300"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
