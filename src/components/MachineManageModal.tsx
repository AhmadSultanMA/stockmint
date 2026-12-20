'use client';

import { useEffect, useMemo, useState } from 'react';
import { getLevelProgress } from '@/lib/levels';
import type { UpdateHoldingInput } from '@/lib/storage';
import type { HoldingMetrics, ThemeMode } from '@/lib/types';
import {
  calculateWeightedAvgBuyPrice,
  formatIDR,
  formatSignedIDR,
  formatSignedPct,
} from '@/lib/yield-math';

export interface MachineManageModalProps {
  metric: HoldingMetrics;
  theme: ThemeMode;
  onClose: () => void;
  onUpdateHolding: (holdingId: string, patch: UpdateHoldingInput) => void;
  onAddShares: (
    holdingId: string,
    addedLots: number,
    buyPriceIDR: number
  ) => void;
  onResetPosition: (holdingId: string) => void;
  onDeleteHolding: (holdingId: string) => void;
}

export function MachineManageModal({
  metric,
  theme,
  onClose,
  onUpdateHolding,
  onAddShares,
  onResetPosition,
  onDeleteHolding,
}: MachineManageModalProps) {
  const { holding, quote, tier } = metric;
  const isLight = theme === 'light';
  const isIDX = holding.market === 'IDX';

  const snapshotPriceIDR = quote?.priceIDR ?? 0;
  const snapshotYieldPct = quote?.dividendYieldPct ?? 0;

  const [lotsInput, setLotsInput] = useState<string>(() =>
    String(holding.lots)
  );
  const [avgBuyInput, setAvgBuyInput] = useState<string>(() =>
    String(Math.round(metric.avgBuyPriceIDR * 10000) / 10000)
  );
  const [isAddSharesOpen, setIsAddSharesOpen] = useState(false);
  const [addedQtyInput, setAddedQtyInput] = useState('1');
  const [addBuyPriceInput, setAddBuyPriceInput] = useState<string>(() =>
    String(
      Math.round(
        (snapshotPriceIDR > 0 ? snapshotPriceIDR : metric.avgBuyPriceIDR) * 100
      ) / 100
    )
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

  const addSharesPreview = useMemo(() => {
    const parsedAddedLots = Number(addedQtyInput);
    const parsedAddPrice = Number(addBuyPriceInput);
    const validAddedLots =
      addedQtyInput.trim() !== '' &&
      Number.isFinite(parsedAddedLots) &&
      parsedAddedLots > 0
        ? parsedAddedLots
        : 0;
    const validAddPrice =
      addBuyPriceInput.trim() !== '' &&
      Number.isFinite(parsedAddPrice) &&
      parsedAddPrice >= 0
        ? parsedAddPrice
        : 0;

    const addedShares = validAddedLots * holding.sharesPerLot;
    const nextLots =
      Math.round((holding.lots + validAddedLots) * 10000) / 10000;
    const nextShares = metric.shares + addedShares;
    const nextAvgBuyPriceIDR =
      validAddedLots > 0
        ? calculateWeightedAvgBuyPrice(
            metric.shares,
            metric.avgBuyPriceIDR,
            addedShares,
            validAddPrice
          )
        : metric.avgBuyPriceIDR;

    return {
      validAddedLots,
      validAddPrice,
      addedShares,
      nextLots,
      nextShares,
      nextAvgBuyPriceIDR,
    };
  }, [
    addedQtyInput,
    addBuyPriceInput,
    holding.lots,
    holding.sharesPerLot,
    metric.shares,
    metric.avgBuyPriceIDR,
  ]);

  const applyLotsValue = (raw: string) => {
    setLotsInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setValidationNote(
        isIDX
          ? 'Enter a valid non-negative lot count.'
          : 'Enter a valid non-negative share count.'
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
    const base = Number.isFinite(Number(lotsInput))
      ? Number(lotsInput)
      : holding.lots;
    const next = Math.max(0, Math.round((base + delta) * 10000) / 10000);
    setLotsInput(String(next));
    setValidationNote(null);
    onUpdateHolding(holding.id, { lots: next });
  };

  const applyAvgBuyPrice = (raw: string) => {
    setAvgBuyInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setValidationNote('Enter a valid non-negative average buy price in IDR.');
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setValidationNote('Average buy price must be a non-negative number.');
      return;
    }
    setValidationNote(null);
    onUpdateHolding(holding.id, { avgBuyPriceIDR: parsed });
  };

  const handleApplyAddShares = () => {
    const parsedLots = Number(addedQtyInput);
    if (
      !addedQtyInput.trim() ||
      !Number.isFinite(parsedLots) ||
      parsedLots <= 0
    ) {
      setValidationNote(
        isIDX
          ? 'Added lots must be greater than 0.'
          : 'Added shares must be greater than 0.'
      );
      return;
    }

    const parsedBuyPrice = Number(addBuyPriceInput);
    if (
      !addBuyPriceInput.trim() ||
      !Number.isFinite(parsedBuyPrice) ||
      parsedBuyPrice < 0
    ) {
      setValidationNote('Enter a valid non-negative buy price in IDR/share.');
      return;
    }

    const addedShares = parsedLots * holding.sharesPerLot;
    const nextAvg = calculateWeightedAvgBuyPrice(
      metric.shares,
      metric.avgBuyPriceIDR,
      addedShares,
      parsedBuyPrice
    );
    const nextLots = Math.round((holding.lots + parsedLots) * 10000) / 10000;

    onAddShares(holding.id, parsedLots, parsedBuyPrice);
    setLotsInput(String(nextLots));
    setAvgBuyInput(String(nextAvg));
    setAddedQtyInput('1');
    setValidationNote(null);
    setIsAddSharesOpen(false);
  };

  const pnlColorClass =
    metric.unrealizedPnlIDR > 0
      ? isLight
        ? 'text-emerald-700'
        : 'text-emerald-300'
      : metric.unrealizedPnlIDR < 0
        ? isLight
          ? 'text-rose-600'
          : 'text-rose-300'
        : isLight
          ? 'text-slate-700'
          : 'text-zinc-200';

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
          {/* Live Machine Output & Unrealized P&L Telemetry */}
          <div
            className={`rounded-xl border p-3.5 ${
              isLight
                ? 'border-slate-200 bg-slate-50/90'
                : 'border-zinc-800/80 bg-zinc-900/60'
            }`}
          >
            <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-4">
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
                  Unrealized P&amp;L ({formatSignedPct(metric.unrealizedPnlPct)})
                </span>
                <span className={`text-sm font-semibold ${pnlColorClass}`}>
                  {formatSignedIDR(metric.unrealizedPnlIDR, { compact: true })}
                </span>
              </div>
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Dividend ({metric.effectiveYieldPct.toFixed(2)}%)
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
                className={`flex flex-wrap items-center justify-between gap-1 text-[11px] ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                <span className="font-mono tabular-nums">
                  {metric.shares.toLocaleString('id-ID')} sh · Avg{' '}
                  {formatIDR(metric.avgBuyPriceIDR)} · Mkt{' '}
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

          {/* Direct Holding Quantity & Average Buy Price Editors + Add Shares Trigger */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold uppercase tracking-wider ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                Position &amp; Cost Basis
              </span>
              <button
                type="button"
                onClick={() => {
                  setValidationNote(null);
                  setIsAddSharesOpen((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  isAddSharesOpen
                    ? isLight
                      ? 'border-slate-300 bg-slate-200 text-slate-800'
                      : 'border-zinc-700 bg-zinc-800 text-zinc-200'
                    : isLight
                      ? 'border-emerald-600/40 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                }`}
              >
                {isAddSharesOpen ? 'Close Add Shares' : '+ Add Shares'}
              </button>
            </div>

            {/* Weighted-Average Add Shares Sub-View */}
            {isAddSharesOpen && (
              <div
                className={`space-y-3 rounded-xl border p-3.5 ${
                  isLight
                    ? 'border-emerald-300 bg-emerald-50/70'
                    : 'border-emerald-500/35 bg-emerald-950/25'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`text-xs font-semibold ${
                      isLight ? 'text-emerald-900' : 'text-emerald-200'
                    }`}
                  >
                    Add Shares (Weighted Average Buy Price)
                  </span>
                  {snapshotPriceIDR > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setAddBuyPriceInput(
                          String(Math.round(snapshotPriceIDR * 100) / 100)
                        )
                      }
                      className={`text-[11px] font-medium underline-offset-2 hover:underline ${
                        isLight ? 'text-emerald-700' : 'text-emerald-300'
                      }`}
                    >
                      Use Market ({formatIDR(snapshotPriceIDR)})
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor={`add-shares-qty-${holding.id}`}
                      className={`block text-[11px] font-medium ${
                        isLight ? 'text-slate-700' : 'text-zinc-300'
                      }`}
                    >
                      {isIDX
                        ? `Added Lots (1 lot = ${holding.sharesPerLot} sh)`
                        : 'Added Shares'}
                    </label>
                    <input
                      id={`add-shares-qty-${holding.id}`}
                      type="number"
                      step="any"
                      min="0"
                      value={addedQtyInput}
                      onChange={(e) => setAddedQtyInput(e.target.value)}
                      className={`w-full rounded-lg border px-3 py-1.5 font-mono text-sm tabular-nums focus:border-emerald-500 focus:outline-none ${
                        isLight
                          ? 'border-emerald-300 bg-white text-slate-900'
                          : 'border-zinc-700 bg-zinc-950 text-zinc-100'
                      }`}
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor={`add-shares-price-${holding.id}`}
                      className={`block text-[11px] font-medium ${
                        isLight ? 'text-slate-700' : 'text-zinc-300'
                      }`}
                    >
                      Buy Price (IDR / share)
                    </label>
                    <input
                      id={`add-shares-price-${holding.id}`}
                      type="number"
                      step="any"
                      min="0"
                      value={addBuyPriceInput}
                      onChange={(e) => setAddBuyPriceInput(e.target.value)}
                      className={`w-full rounded-lg border px-3 py-1.5 font-mono text-sm tabular-nums focus:border-emerald-500 focus:outline-none ${
                        isLight
                          ? 'border-emerald-300 bg-white text-slate-900'
                          : 'border-zinc-700 bg-zinc-950 text-zinc-100'
                      }`}
                    />
                  </div>
                </div>

                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 font-mono text-xs tabular-nums ${
                    isLight
                      ? 'border-emerald-200 bg-white/85 text-slate-800'
                      : 'border-emerald-500/20 bg-zinc-950/70 text-zinc-200'
                  }`}
                >
                  <div>
                    <span
                      className={`block font-sans text-[10px] ${
                        isLight ? 'text-slate-500' : 'text-zinc-400'
                      }`}
                    >
                      New Total Quantity
                    </span>
                    <span className="font-semibold">
                      {isIDX
                        ? `${addSharesPreview.nextLots} lots (${addSharesPreview.nextShares.toLocaleString('id-ID')} sh)`
                        : `${addSharesPreview.nextShares.toLocaleString('id-ID')} shares`}
                    </span>
                  </div>
                  <div className="text-right">
                    <span
                      className={`block font-sans text-[10px] ${
                        isLight ? 'text-slate-500' : 'text-zinc-400'
                      }`}
                    >
                      New Weighted Avg Buy
                    </span>
                    <span
                      className={`font-semibold ${
                        isLight ? 'text-emerald-700' : 'text-emerald-300'
                      }`}
                    >
                      {formatIDR(addSharesPreview.nextAvgBuyPriceIDR, {
                        decimals:
                          addSharesPreview.nextAvgBuyPriceIDR % 1 === 0 ? 0 : 2,
                      })}
                      /sh
                    </span>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleApplyAddShares}
                    className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                  >
                    Apply Add Shares
                  </button>
                </div>
              </div>
            )}

            {/* Direct Lots / Shares Input */}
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

            {/* Direct Average Buy Price Input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor={`manage-avg-buy-${holding.id}`}
                  className={`text-xs font-semibold ${
                    isLight ? 'text-slate-700' : 'text-zinc-200'
                  }`}
                >
                  Average Buy Price (IDR / share)
                </label>
                <span
                  className={`font-mono text-xs tabular-nums ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Cost Basis: {formatIDR(metric.costBasisIDR, { compact: true })}
                </span>
              </div>

              <input
                id={`manage-avg-buy-${holding.id}`}
                type="number"
                step="any"
                min="0"
                value={avgBuyInput}
                onChange={(e) => applyAvgBuyPrice(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-500 focus:outline-none ${
                  isLight
                    ? 'border-slate-300 bg-white text-slate-900'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-100'
                }`}
              />
            </div>
          </div>

          {/* Read-only Daily Market Snapshot */}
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
          </div>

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
