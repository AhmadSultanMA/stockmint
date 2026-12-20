'use client';

import { useEffect, useState } from 'react';
import type { SelectedEntity } from './FactoryScene';
import type { HoldingMetrics, JobMetrics, ThemeMode } from '@/lib/types';
import { formatIDR, formatSignedIDR, formatSignedPct } from '@/lib/yield-math';

export interface HoldingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  holdingsMetrics: readonly HoldingMetrics[];
  jobsMetrics: readonly JobMetrics[];
  selectedEntity?: SelectedEntity;
  theme?: ThemeMode;
  onSelectEntity?: (entity: SelectedEntity) => void;
  onManageHolding: (id: string) => void;
  onDeleteHolding: (id: string) => void;
  onManageJob: (id: string) => void;
  onDeleteJob: (id: string) => void;
  onOpenAdd: () => void;
  onOpenAddJob: () => void;
  onResetAll: () => void;
}

export function HoldingsDrawer({
  isOpen,
  onClose,
  holdingsMetrics,
  jobsMetrics,
  selectedEntity,
  theme = 'dark',
  onSelectEntity,
  onManageHolding,
  onDeleteHolding,
  onManageJob,
  onDeleteJob,
  onOpenAdd,
  onOpenAddJob,
  onResetAll,
}: HoldingsDrawerProps) {
  const [confirmReset, setConfirmReset] = useState(false);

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

  const handleConfirmReset = () => {
    onResetAll();
    setConfirmReset(false);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Manage Floor Entities"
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
              Floor Roster ({holdingsMetrics.length + jobsMetrics.length})
            </h2>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Click Edit to open each machine or miner&apos;s dedicated panel
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close floor drawer"
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-emerald-400/60 ${
              isLight
                ? 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600 hover:text-zinc-50'
            }`}
          >
            Close
          </button>
        </div>

        {/* Holdings & Jobs Lists */}
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
          {/* Stock Holdings Section */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3
                className={`text-xs font-semibold uppercase tracking-wider ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                Stock Machines ({holdingsMetrics.length})
              </h3>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdd();
                }}
                className={`text-xs font-semibold ${
                  isLight
                    ? 'text-emerald-700 hover:text-emerald-800'
                    : 'text-emerald-300 hover:text-emerald-200'
                }`}
              >
                + Add Stock
              </button>
            </div>

            {holdingsMetrics.length === 0 ? (
              <div
                className={`rounded-xl border border-dashed p-4 text-center ${
                  isLight
                    ? 'border-slate-300 bg-slate-50'
                    : 'border-zinc-800 bg-zinc-900/30'
                }`}
              >
                <p
                  className={`text-xs ${
                    isLight ? 'text-slate-600' : 'text-zinc-400'
                  }`}
                >
                  No stock machines yet. Add an IDX or Global stock for passive dividend minting.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {holdingsMetrics.map((metric) => {
                  const { holding, tier } = metric;
                  const isSelected =
                    selectedEntity?.kind === 'holding' &&
                    selectedEntity.id === holding.id;
                  const pnlColor =
                    metric.unrealizedPnlIDR > 0.005
                      ? isLight
                        ? 'text-emerald-700'
                        : 'text-emerald-300'
                      : metric.unrealizedPnlIDR < -0.005
                        ? isLight
                          ? 'text-rose-600'
                          : 'text-rose-300'
                        : isLight
                          ? 'text-slate-700'
                          : 'text-zinc-300';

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
                          onClick={() =>
                            onSelectEntity?.({ kind: 'holding', id: holding.id })
                          }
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
                            · Avg {formatIDR(metric.avgBuyPriceIDR)}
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
                        className={`mt-2 grid grid-cols-3 gap-2 border-t pt-2 font-mono text-xs tabular-nums ${
                          isLight ? 'border-slate-200' : 'border-zinc-800/70'
                        }`}
                      >
                        <div>
                          <span
                            className={`block font-sans text-[10px] ${
                              isLight ? 'text-slate-500' : 'text-zinc-500'
                            }`}
                          >
                            Equity
                          </span>
                          <span
                            className={isLight ? 'text-slate-800' : 'text-zinc-200'}
                          >
                            {formatIDR(metric.equityIDR, { compact: true })}
                          </span>
                        </div>
                        <div>
                          <span
                            className={`block font-sans text-[10px] ${
                              isLight ? 'text-slate-500' : 'text-zinc-500'
                            }`}
                          >
                            P&amp;L ({formatSignedPct(metric.unrealizedPnlPct)})
                          </span>
                          <span className={pnlColor}>
                            {formatSignedIDR(metric.unrealizedPnlIDR, {
                              compact: true,
                            })}
                          </span>
                        </div>
                        <div className="text-right">
                          <span
                            className={`block font-sans text-[10px] ${
                              isLight ? 'text-slate-500' : 'text-zinc-500'
                            }`}
                          >
                            Div ({metric.effectiveYieldPct.toFixed(1)}%)
                          </span>
                          <span
                            className={
                              isLight ? 'text-emerald-700' : 'text-emerald-300'
                            }
                          >
                            {formatIDR(metric.annualDividendIDR, {
                              compact: true,
                            })}
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Job Rock Miners Section */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3
                className={`text-xs font-semibold uppercase tracking-wider ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                Job Rock Miners ({jobsMetrics.length})
              </h3>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAddJob();
                }}
                className={`text-xs font-semibold ${
                  isLight
                    ? 'text-amber-700 hover:text-amber-800'
                    : 'text-amber-300 hover:text-amber-200'
                }`}
              >
                + Add Job
              </button>
            </div>

            {jobsMetrics.length === 0 ? (
              <div
                className={`rounded-xl border border-dashed p-4 text-center ${
                  isLight
                    ? 'border-slate-300 bg-slate-50'
                    : 'border-zinc-800 bg-zinc-900/30'
                }`}
              >
                <p
                  className={`text-xs ${
                    isLight ? 'text-slate-600' : 'text-zinc-400'
                  }`}
                >
                  No job miners yet. Add a role with a monthly IDR salary range.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {jobsMetrics.map((jm) => {
                  const { job } = jm;
                  const isSelected =
                    selectedEntity?.kind === 'job' &&
                    selectedEntity.id === job.id;
                  const hasRange = jm.minSalaryIDR !== jm.maxSalaryIDR;

                  return (
                    <li
                      key={job.id}
                      className={`rounded-xl border p-3.5 transition ${
                        isSelected
                          ? isLight
                            ? 'border-amber-500/60 bg-amber-50'
                            : 'border-amber-500/60 bg-amber-950/20'
                          : isLight
                            ? 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                            : 'border-zinc-800 bg-zinc-900/50 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onSelectEntity?.({ kind: 'job', id: job.id })
                          }
                          className="text-left focus:outline-none"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`text-sm font-semibold ${
                                isLight ? 'text-slate-900' : 'text-zinc-50'
                              }`}
                            >
                              {job.title}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                isLight
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-amber-500/20 text-amber-200'
                              }`}
                            >
                              MINER · {jm.basis.toUpperCase()}
                            </span>
                          </div>
                          <p
                            className={`mt-1 font-mono text-xs tabular-nums ${
                              isLight ? 'text-slate-500' : 'text-zinc-400'
                            }`}
                          >
                            {hasRange
                              ? `${formatIDR(jm.minSalaryIDR, { compact: true })} – ${formatIDR(jm.maxSalaryIDR, { compact: true })}/mo`
                              : `${formatIDR(jm.monthlySalaryIDR, { compact: true })}/mo`}
                          </p>
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onManageJob(job.id);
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
                            onClick={() => onDeleteJob(job.id)}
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
                            className={`block font-sans text-[10px] ${
                              isLight ? 'text-slate-500' : 'text-zinc-500'
                            }`}
                          >
                            Annual Salary
                          </span>
                          <span
                            className={isLight ? 'text-slate-800' : 'text-zinc-200'}
                          >
                            {formatIDR(jm.annualSalaryIDR, { compact: true })}/yr
                          </span>
                        </div>
                        <div className="text-right">
                          <span
                            className={`block font-sans text-[10px] ${
                              isLight ? 'text-slate-500' : 'text-zinc-500'
                            }`}
                          >
                            Mining Drip
                          </span>
                          <span
                            className={
                              isLight ? 'text-amber-700' : 'text-amber-300'
                            }
                          >
                            +{formatIDR(jm.perSecondIDR, {
                              decimals: jm.perSecondIDR < 1 ? 3 : 2,
                            })}
                            /s
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Reset Footer */}
        <div
          className={`flex items-center justify-end border-t px-5 py-3.5 ${
            isLight
              ? 'border-slate-200 bg-slate-50/90'
              : 'border-zinc-800 bg-zinc-950/90'
          }`}
        >
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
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
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs ${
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
      </aside>
    </div>
  );
}
