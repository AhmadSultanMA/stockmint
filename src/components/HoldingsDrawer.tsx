'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { getLevelTier } from '@/lib/levels';
import {
  exportHoldingsJSON,
  type NewHoldingInput,
  type UpdateHoldingInput,
} from '@/lib/storage';
import {
  DEFAULT_SHARES_PER_LOT,
  type HoldingMetrics,
  type Market,
  type ThemeMode,
} from '@/lib/types';
import { formatIDR, normalizeTicker } from '@/lib/yield-math';

export interface HoldingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  holdingsMetrics: readonly HoldingMetrics[];
  selectedHoldingId?: string | null;
  theme?: ThemeMode;
  onSelectHolding?: (id: string) => void;
  onAddHolding: (input: NewHoldingInput) => void;
  onUpdateHolding: (id: string, patch: UpdateHoldingInput) => void;
  onDeleteHolding: (id: string) => void;
  onSeedDemo: () => void;
  onImportJSON: (
    raw: string
  ) => { ok: true; count: number } | { ok: false; error: string };
  onResetAll: () => void;
}

interface FormState {
  ticker: string;
  market: Market;
  lots: string;
  sharesPerLot: string;
  manualPriceIDR: string;
  manualYieldPct: string;
}

function createInitialForm(market: Market = 'IDX'): FormState {
  return {
    ticker: '',
    market,
    lots: '10',
    sharesPerLot: String(DEFAULT_SHARES_PER_LOT[market]),
    manualPriceIDR: '',
    manualYieldPct: '',
  };
}

function parseOptionalNonNegative(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) {
    return 'invalid';
  }
  return num;
}

export function HoldingsDrawer({
  isOpen,
  onClose,
  holdingsMetrics,
  selectedHoldingId,
  theme = 'dark',
  onSelectHolding,
  onAddHolding,
  onUpdateHolding,
  onDeleteHolding,
  onSeedDemo,
  onImportJSON,
  onResetAll,
}: HoldingsDrawerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(() => createInitialForm('IDX'));
  const [formError, setFormError] = useState<string | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{
    tone: 'ok' | 'error';
    message: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Close drawer on Escape key
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const editingMetric = useMemo(
    () =>
      editingId
        ? holdingsMetrics.find((m) => m.holding.id === editingId) ?? null
        : null,
    [editingId, holdingsMetrics]
  );

  // Live tier preview as the user fills lots/overrides
  const preview = useMemo(() => {
    const lotsNum = Number(form.lots);
    const splNum = Number(form.sharesPerLot);
    const shares =
      Number.isFinite(lotsNum) &&
      lotsNum >= 0 &&
      Number.isFinite(splNum) &&
      splNum > 0
        ? lotsNum * splNum
        : 0;

    const manualPrice = parseOptionalNonNegative(form.manualPriceIDR);
    const fallbackQuotePrice = editingMetric?.quote?.priceIDR ?? 0;
    const effectivePrice =
      typeof manualPrice === 'number' ? manualPrice : fallbackQuotePrice;

    const equityIDR = shares * effectivePrice;
    const tier = getLevelTier(equityIDR);
    return { shares, equityIDR, tier, hasPrice: effectivePrice > 0 };
  }, [form.lots, form.sharesPerLot, form.manualPriceIDR, editingMetric]);

  if (!isOpen) {
    return null;
  }

  const handleMarketChange = (market: Market) => {
    setForm((prev) => ({
      ...prev,
      market,
      sharesPerLot: String(DEFAULT_SHARES_PER_LOT[market]),
    }));
  };

  const resetForm = () => {
    setEditingId(null);
    setForm(createInitialForm('IDX'));
    setFormError(null);
  };

  const startEdit = (metric: HoldingMetrics) => {
    const { holding } = metric;
    setEditingId(holding.id);
    setForm({
      ticker: holding.ticker,
      market: holding.market,
      lots: String(holding.lots),
      sharesPerLot: String(holding.sharesPerLot),
      manualPriceIDR:
        holding.manualPriceIDR !== undefined ? String(holding.manualPriceIDR) : '',
      manualYieldPct:
        holding.manualYieldPct !== undefined ? String(holding.manualYieldPct) : '',
    });
    setFormError(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const normalized = normalizeTicker(form.ticker, form.market);
    if (!normalized) {
      setFormError('Ticker is required (e.g. BBCA for IDX or AAPL for US).');
      return;
    }

    const lots = Number(form.lots);
    if (!Number.isFinite(lots) || lots < 0) {
      setFormError('Lots / shares must be a valid non-negative number.');
      return;
    }

    const sharesPerLot = Number(form.sharesPerLot);
    if (!Number.isFinite(sharesPerLot) || sharesPerLot <= 0) {
      setFormError('Shares per lot must be greater than 0.');
      return;
    }

    const manualPrice = parseOptionalNonNegative(form.manualPriceIDR);
    if (manualPrice === 'invalid') {
      setFormError('Manual price (IDR) must be a valid non-negative number.');
      return;
    }

    const manualYield = parseOptionalNonNegative(form.manualYieldPct);
    if (manualYield === 'invalid') {
      setFormError('Manual yield (%) must be a valid non-negative number.');
      return;
    }

    if (editingId) {
      onUpdateHolding(editingId, {
        ticker: normalized,
        market: form.market,
        lots,
        sharesPerLot,
        manualPriceIDR: manualPrice,
        manualYieldPct: manualYield,
      });
      resetForm();
      return;
    }

    onAddHolding({
      ticker: normalized,
      market: form.market,
      lots,
      sharesPerLot,
      manualPriceIDR: manualPrice ?? undefined,
      manualYieldPct: manualYield ?? undefined,
    });
    resetForm();
  };

  const handleExport = () => {
    try {
      const json = exportHoldingsJSON(holdingsMetrics.map((m) => m.holding));
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      anchor.href = url;
      anchor.download = `stockmint-holdings-${stamp}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setBackupFeedback({
        tone: 'ok',
        message: `Exported ${holdingsMetrics.length} holdings to JSON.`,
      });
    } catch {
      setBackupFeedback({
        tone: 'error',
        message: 'Could not export JSON backup in this browser.',
      });
    }
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    try {
      const text = await file.text();
      const result = onImportJSON(text);
      if (result.ok) {
        resetForm();
        setBackupFeedback({
          tone: 'ok',
          message: `Imported ${result.count} holdings from ${file.name}.`,
        });
      } else {
        setBackupFeedback({
          tone: 'error',
          message: result.error,
        });
      }
    } catch {
      setBackupFeedback({
        tone: 'error',
        message: 'Failed to read the selected JSON file.',
      });
    }
  };

  const handleConfirmReset = () => {
    onResetAll();
    resetForm();
    setConfirmReset(false);
    setBackupFeedback({
      tone: 'ok',
      message: 'Cleared all local holdings and reset storage.',
    });
  };

  const isLight = theme === 'light';

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Manage Holdings"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        className={`flex h-full w-full max-w-md flex-col border-l shadow-2xl transition-colors ${
          isLight
            ? 'border-slate-200 bg-white text-slate-900'
            : 'border-zinc-800 bg-zinc-950 text-zinc-100'
        }`}
      >
        {/* Drawer Header */}
        <div
          className={`flex items-center justify-between border-b px-5 py-4 ${
            isLight ? 'border-slate-200' : 'border-zinc-800'
          }`}
        >
          <div>
            <h2
              className={`text-base font-semibold tracking-tight ${
                isLight ? 'text-slate-900' : 'text-zinc-50'
              }`}
            >
              Factory Holdings
            </h2>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Stored locally in your browser · 1 machine per holding
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close holdings drawer"
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-emerald-400/60 ${
              isLight
                ? 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600 hover:text-zinc-50'
            }`}
          >
            Close
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Add / Edit Form */}
          <form
            onSubmit={handleSubmit}
            className={`space-y-3 rounded-xl border p-4 ${
              isLight
                ? 'border-slate-200 bg-slate-50'
                : 'border-zinc-800 bg-zinc-900/60'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3
                className={`text-xs font-semibold uppercase tracking-wider ${
                  isLight ? 'text-slate-600' : 'text-zinc-300'
                }`}
              >
                {editingId ? 'Edit Holding' : 'Add Holding'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className={`text-xs ${
                    isLight
                      ? 'text-slate-500 hover:text-slate-800'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Cancel edit
                </button>
              )}
            </div>

            {/* Market Selector */}
            <div className="grid grid-cols-3 gap-1.5">
              {(['IDX', 'US', 'GLOBAL'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleMarketChange(m)}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                    form.market === m
                      ? isLight
                        ? 'border-emerald-600/50 bg-emerald-100 text-emerald-800'
                        : 'border-emerald-500/60 bg-emerald-500/20 text-emerald-100'
                      : isLight
                        ? 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  {m === 'IDX' ? 'IDX (100/lot)' : m === 'US' ? 'US (Shares)' : 'Global'}
                </button>
              ))}
            </div>

            {/* Ticker + Quantity */}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className={`text-[11px] font-medium ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                  Ticker {form.market === 'IDX' ? '(auto .JK)' : ''}
                </span>
                <input
                  type="text"
                  value={form.ticker}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, ticker: e.target.value }))
                  }
                  placeholder={form.market === 'IDX' ? 'BBCA' : 'AAPL'}
                  className={`w-full rounded-lg border px-3 py-2 font-mono text-sm uppercase focus:border-emerald-500 focus:outline-none ${
                    isLight
                      ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-100 placeholder:text-zinc-600'
                  }`}
                />
              </label>

              <label className="block space-y-1">
                <span className={`text-[11px] font-medium ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                  {form.market === 'IDX' ? 'Lots (×100 sh)' : 'Shares'}
                </span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={form.lots}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, lots: e.target.value }))
                  }
                  className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-500 focus:outline-none ${
                    isLight
                      ? 'border-slate-300 bg-white text-slate-900'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-100'
                  }`}
                />
              </label>
            </div>

            {/* Manual Overrides */}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className={`text-[11px] font-medium ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                  Manual Price (IDR)
                </span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={form.manualPriceIDR}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      manualPriceIDR: e.target.value,
                    }))
                  }
                  placeholder="Optional"
                  className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-500 focus:outline-none ${
                    isLight
                      ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-100 placeholder:text-zinc-600'
                  }`}
                />
              </label>

              <label className="block space-y-1">
                <span className={`text-[11px] font-medium ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                  Manual Yield (%)
                </span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={form.manualYieldPct}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      manualYieldPct: e.target.value,
                    }))
                  }
                  placeholder="Optional"
                  className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-500 focus:outline-none ${
                    isLight
                      ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-100 placeholder:text-zinc-600'
                  }`}
                />
              </label>
            </div>

            {/* Live Share & Tier Preview */}
            <div
              className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                isLight
                  ? 'border-slate-200 bg-white'
                  : 'border-zinc-800/80 bg-zinc-950/70'
              }`}
            >
              <span className={`font-mono tabular-nums ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                {preview.shares.toLocaleString('id-ID')} shares
              </span>
              {preview.hasPrice ? (
                <span
                  className="font-medium"
                  style={{ color: isLight ? preview.tier.color : preview.tier.accent }}
                >
                  Lv.{preview.tier.level} {preview.tier.name} (
                  {formatIDR(preview.equityIDR, { compact: true })})
                </span>
              ) : (
                <span className={isLight ? 'text-slate-400' : 'text-zinc-500'}>
                  Uses daily quote price after save
                </span>
              )}
            </div>

            {formError && (
              <p
                role="alert"
                className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-200"
              >
                {formError}
              </p>
            )}

            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-300"
            >
              {editingId ? 'Save Changes' : 'Add Machine to Factory'}
            </button>
          </form>

          {/* Holdings List */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Active Machines ({holdingsMetrics.length})
              </h3>
              {holdingsMetrics.length === 0 && (
                <button
                  type="button"
                  onClick={onSeedDemo}
                  className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
                >
                  Load Demo Portfolio
                </button>
              )}
            </div>

            {holdingsMetrics.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 p-6 text-center">
                <p className="text-sm font-medium text-zinc-300">
                  No machines in your factory yet
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Add an IDX or US ticker above, or load the demo portfolio to
                  preview leveled machines immediately.
                </p>
                <button
                  type="button"
                  onClick={onSeedDemo}
                  className="mt-3 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
                >
                  Seed Demo Portfolio
                </button>
              </div>
            ) : (
              <ul className="space-y-2">
                {holdingsMetrics.map((metric) => {
                  const { holding, tier } = metric;
                  const isSelected = selectedHoldingId === holding.id;

                  return (
                    <li
                      key={holding.id}
                      className={`rounded-xl border p-3 transition ${
                        isSelected
                          ? isLight
                            ? 'border-emerald-500/60 bg-emerald-50'
                            : 'border-emerald-500/60 bg-emerald-950/20'
                          : isLight
                            ? 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                            : 'border-zinc-800 bg-zinc-900/50 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectHolding?.(holding.id)}
                          className="text-left focus:outline-none"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`font-mono text-sm font-semibold ${
                                isLight ? 'text-slate-900' : 'text-zinc-50'
                              }`}
                            >
                              {holding.ticker}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                isLight
                                  ? 'bg-slate-200 text-slate-700'
                                  : 'bg-zinc-800 text-zinc-300'
                              }`}
                            >
                              {holding.market}
                            </span>
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                              style={{
                                backgroundColor: isLight ? `${tier.color}1F` : `${tier.color}33`,
                                color: isLight ? tier.color : tier.accent,
                              }}
                            >
                              Lv.{tier.level} {tier.name}
                            </span>
                            {(metric.isManualPrice || metric.isManualYield) && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                  isLight
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-amber-500/20 text-amber-200'
                                }`}
                              >
                                Manual
                              </span>
                            )}
                            {metric.effectiveYieldPct === 0 && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] ${
                                  isLight
                                    ? 'bg-slate-200 text-slate-500'
                                    : 'bg-zinc-800 text-zinc-400'
                                }`}
                              >
                                0% yield
                              </span>
                            )}
                          </div>
                          <p className={`mt-1 font-mono text-xs tabular-nums ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                            {holding.market === 'IDX'
                              ? `${holding.lots} lots (${metric.shares.toLocaleString('id-ID')} sh)`
                              : `${metric.shares.toLocaleString('id-ID')} shares`}{' '}
                            · {metric.effectiveYieldPct.toFixed(2)}%
                          </p>
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEdit(metric)}
                            className={`rounded-md border px-2 py-1 text-[11px] font-medium ${
                              isLight
                                ? 'border-slate-300 text-slate-700 hover:border-slate-400 hover:text-slate-900'
                                : 'border-zinc-700/80 text-zinc-300 hover:border-zinc-500 hover:text-zinc-50'
                            }`}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (editingId === holding.id) {
                                resetForm();
                              }
                              onDeleteHolding(holding.id);
                            }}
                            className={`rounded-md border px-2 py-1 text-[11px] font-medium ${
                              isLight
                                ? 'border-rose-300 text-rose-600 hover:bg-rose-50'
                                : 'border-rose-500/30 text-rose-300 hover:bg-rose-500/15'
                            }`}
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      <div
                        className={`mt-2 grid grid-cols-2 gap-2 border-t pt-2 font-mono text-xs tabular-nums ${
                          isLight ? 'border-slate-200' : 'border-zinc-800/70'
                        }`}
                      >
                        <div>
                          <span className={`block text-[10px] font-sans ${isLight ? 'text-slate-500' : 'text-zinc-500'}`}>
                            Equity
                          </span>
                          <span className={isLight ? 'text-slate-800' : 'text-zinc-200'}>
                            {formatIDR(metric.equityIDR)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className={`block text-[10px] font-sans ${isLight ? 'text-slate-500' : 'text-zinc-500'}`}>
                            Est. Dividend / yr
                          </span>
                          <span className={isLight ? 'text-emerald-700' : 'text-emerald-300'}>
                            {formatIDR(metric.annualDividendIDR)}
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Backup & Reset Footer */}
        <div
          className={`space-y-2.5 border-t px-5 py-3.5 ${
            isLight
              ? 'border-slate-200 bg-slate-50/90'
              : 'border-zinc-800 bg-zinc-950/90'
          }`}
        >
          {backupFeedback && (
            <p
              role="status"
              className={`rounded-lg border px-3 py-1.5 text-xs ${
                backupFeedback.tone === 'ok'
                  ? isLight
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                    : 'border-emerald-500/30 bg-emerald-950/40 text-emerald-200'
                  : isLight
                    ? 'border-rose-300 bg-rose-50 text-rose-700'
                    : 'border-rose-500/30 bg-rose-950/40 text-rose-200'
              }`}
            >
              {backupFeedback.message}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExport}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                  isLight
                    ? 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                    : 'border-zinc-700/80 bg-zinc-900 text-zinc-200 hover:border-zinc-500'
                }`}
              >
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                  isLight
                    ? 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                    : 'border-zinc-700/80 bg-zinc-900 text-zinc-200 hover:border-zinc-500'
                }`}
              >
                Import JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                  isLight
                    ? 'border-rose-300 bg-rose-50 text-rose-600 hover:bg-rose-100'
                    : 'border-rose-500/30 bg-rose-950/30 text-rose-300 hover:bg-rose-950/60'
                }`}
              >
                Reset All
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleConfirmReset}
                  className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className={`rounded-lg border px-2 py-1.5 text-xs ${
                    isLight
                      ? 'border-slate-300 text-slate-700 hover:text-slate-900'
                      : 'border-zinc-700 text-zinc-300 hover:text-zinc-100'
                  }`}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
