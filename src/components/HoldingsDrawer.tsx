'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { exportHoldingsJSON } from '@/lib/storage';
import type { HoldingMetrics, ThemeMode } from '@/lib/types';
import { formatIDR } from '@/lib/yield-math';

export interface HoldingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  holdingsMetrics: readonly HoldingMetrics[];
  selectedHoldingId?: string | null;
  theme?: ThemeMode;
  onSelectHolding?: (id: string) => void;
  onManageHolding: (id: string) => void;
  onDeleteHolding: (id: string) => void;
  onOpenAdd: () => void;
  onSeedDemo: () => void;
  onImportJSON: (
    raw: string
  ) => { ok: true; count: number } | { ok: false; error: string };
  onResetAll: () => void;
}

export function HoldingsDrawer({
  isOpen,
  onClose,
  holdingsMetrics,
  selectedHoldingId,
  theme = 'dark',
  onSelectHolding,
  onManageHolding,
  onDeleteHolding,
  onOpenAdd,
  onSeedDemo,
  onImportJSON,
  onResetAll,
}: HoldingsDrawerProps) {
  const [backupFeedback, setBackupFeedback] = useState<{
    tone: 'ok' | 'error';
    message: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  if (!isOpen) {
    return null;
  }

  const isLight = theme === 'light';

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
    setConfirmReset(false);
    setBackupFeedback({
      tone: 'ok',
      message: 'Cleared all local holdings and reset storage.',
    });
  };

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
              Owned Holdings ({holdingsMetrics.length})
            </h2>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Click Edit to open each machine&apos;s dedicated panel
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

        {/* Holdings List Only */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {holdingsMetrics.length === 0 ? (
            <div
              className={`rounded-xl border border-dashed p-6 text-center ${
                isLight
                  ? 'border-slate-300 bg-slate-50'
                  : 'border-zinc-800 bg-zinc-900/30'
              }`}
            >
              <p
                className={`text-sm font-medium ${
                  isLight ? 'text-slate-700' : 'text-zinc-300'
                }`}
              >
                No holdings in your portfolio yet
              </p>
              <p
                className={`mt-1 text-xs ${
                  isLight ? 'text-slate-500' : 'text-zinc-500'
                }`}
              >
                Use the <strong>+ Add</strong> button in the top bar to pick a
                stock from the daily API list, or load the demo portfolio.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAdd();
                  }}
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  + Add Stock
                </button>
                <button
                  type="button"
                  onClick={onSeedDemo}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    isLight
                      ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-500'
                  }`}
                >
                  Seed Demo Portfolio
                </button>
              </div>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {holdingsMetrics.map((metric) => {
                const { holding, tier } = metric;
                const isSelected = selectedHoldingId === holding.id;

                return (
                  <li
                    key={holding.id}
                    className={`rounded-xl border p-3.5 transition ${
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
                              backgroundColor: isLight
                                ? `${tier.color}1F`
                                : `${tier.color}33`,
                              color: isLight ? tier.color : tier.accent,
                            }}
                          >
                            Lv.{tier.level} {tier.name}
                          </span>
                        </div>
                        <p
                          className={`mt-1 font-mono text-xs tabular-nums ${
                            isLight ? 'text-slate-500' : 'text-zinc-400'
                          }`}
                        >
                          {holding.market === 'IDX'
                            ? `${holding.lots} lots (${metric.shares.toLocaleString('id-ID')} sh)`
                            : `${metric.shares.toLocaleString('id-ID')} shares`}{' '}
                          · {metric.effectiveYieldPct.toFixed(2)}%
                        </p>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onManageHolding(holding.id);
                          }}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                            isLight
                              ? 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:text-slate-900'
                              : 'border-zinc-700/80 text-zinc-200 hover:border-zinc-500 hover:text-zinc-50'
                          }`}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteHolding(holding.id)}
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
                        <span
                          className={`block text-[10px] font-sans ${
                            isLight ? 'text-slate-500' : 'text-zinc-500'
                          }`}
                        >
                          Equity
                        </span>
                        <span className={isLight ? 'text-slate-800' : 'text-zinc-200'}>
                          {formatIDR(metric.equityIDR)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span
                          className={`block text-[10px] font-sans ${
                            isLight ? 'text-slate-500' : 'text-zinc-500'
                          }`}
                        >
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
