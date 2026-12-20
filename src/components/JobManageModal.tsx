'use client';

import { useEffect, useState } from 'react';
import type { UpdateJobInput } from '@/lib/storage';
import type { JobMetrics, SalaryBasis, ThemeMode } from '@/lib/types';
import { formatIDR } from '@/lib/yield-math';

export interface JobManageModalProps {
  metric: JobMetrics;
  salaryBasis: SalaryBasis;
  theme: ThemeMode;
  onClose: () => void;
  onChangeSalaryBasis: (basis: SalaryBasis) => void;
  onUpdateJob: (jobId: string, patch: UpdateJobInput) => void;
  onResetPosition: (jobId: string) => void;
  onDeleteJob: (jobId: string) => void;
}

export function JobManageModal({
  metric,
  salaryBasis,
  theme,
  onClose,
  onChangeSalaryBasis,
  onUpdateJob,
  onResetPosition,
  onDeleteJob,
}: JobManageModalProps) {
  const { job } = metric;
  const isLight = theme === 'light';

  const [titleInput, setTitleInput] = useState<string>(() => job.title);
  const [minSalaryInput, setMinSalaryInput] = useState<string>(() =>
    String(job.minSalaryIDR)
  );
  const [maxSalaryInput, setMaxSalaryInput] = useState<string>(() =>
    String(job.maxSalaryIDR)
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

  const applyTitle = (raw: string) => {
    setTitleInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setValidationNote('Job title cannot be empty.');
      return;
    }
    setValidationNote(null);
    onUpdateJob(job.id, { title: trimmed });
  };

  const applySalaryRange = (nextMinRaw: string, nextMaxRaw: string) => {
    setMinSalaryInput(nextMinRaw);
    setMaxSalaryInput(nextMaxRaw);

    if (!nextMinRaw.trim() || !nextMaxRaw.trim()) {
      setValidationNote('Enter valid non-negative min and max monthly salaries.');
      return;
    }
    const minVal = Number(nextMinRaw);
    const maxVal = Number(nextMaxRaw);
    if (
      !Number.isFinite(minVal) ||
      minVal < 0 ||
      !Number.isFinite(maxVal) ||
      maxVal < 0
    ) {
      setValidationNote('Salary range values must be non-negative numbers.');
      return;
    }
    if (maxVal < minVal) {
      setValidationNote(
        'Maximum monthly salary must be greater than or equal to minimum salary.'
      );
      return;
    }
    setValidationNote(null);
    onUpdateJob(job.id, { minSalaryIDR: minVal, maxSalaryIDR: maxVal });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Manage job miner ${job.title}`}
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
        {/* Header — strictly isolated to job.id */}
        <div
          className={`flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4 ${
            isLight ? 'border-slate-200' : 'border-zinc-800'
          }`}
        >
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold tracking-tight">
                {job.title}
              </h2>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                  isLight
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-amber-500/20 text-amber-200'
                }`}
              >
                3D MINER
              </span>
            </div>
            <p
              className={`mt-1 font-mono text-[11px] ${
                isLight ? 'text-slate-500' : 'text-zinc-500'
              }`}
            >
              Miner ID: {job.id}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close job miner manager"
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-amber-400/60 ${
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
          {/* Live Miner Output Telemetry + Salary View Basis */}
          <div
            className={`space-y-2.5 rounded-xl border p-3.5 ${
              isLight
                ? 'border-amber-200 bg-amber-50/70'
                : 'border-amber-500/25 bg-zinc-900/60'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  isLight ? 'text-amber-900' : 'text-amber-200'
                }`}
              >
                Salary Drip Basis
              </span>
              <div
                className="inline-flex rounded-lg border p-0.5 text-[11px]"
                role="group"
                aria-label="Salary calculation basis"
              >
                {(['min', 'mid', 'max'] as const).map((b) => {
                  const active = salaryBasis === b;
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => onChangeSalaryBasis(b)}
                      className={`rounded-md px-2 py-0.5 font-mono uppercase transition ${
                        active
                          ? 'bg-amber-500 font-semibold text-zinc-950'
                          : isLight
                            ? 'text-slate-600 hover:text-slate-900'
                            : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {b}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Active Monthly ({salaryBasis.toUpperCase()})
                </span>
                <span className="text-sm font-semibold">
                  {formatIDR(metric.monthlySalaryIDR, { compact: true })}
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
                  className={`text-sm font-semibold ${
                    isLight ? 'text-amber-700' : 'text-amber-300'
                  }`}
                >
                  {formatIDR(metric.annualSalaryIDR, { compact: true })}/yr
                </span>
              </div>
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Mining Drip Rate
                </span>
                <span
                  className={`text-sm font-semibold ${
                    isLight ? 'text-amber-700' : 'text-amber-200'
                  }`}
                >
                  +{formatIDR(metric.perSecondIDR, {
                    decimals: metric.perSecondIDR < 0.01 ? 4 : 2,
                  })}
                  /s
                </span>
              </div>
            </div>

            <div
              className={`font-mono text-[11px] tabular-nums ${
                isLight ? 'text-slate-600' : 'text-zinc-400'
              }`}
            >
              Range: {formatIDR(metric.minSalaryIDR, { compact: true })} –{' '}
              {formatIDR(metric.maxSalaryIDR, { compact: true })}/mo (Mid:{' '}
              {formatIDR(metric.midSalaryIDR, { compact: true })})
            </div>
          </div>

          {/* Editable Title */}
          <div className="space-y-1.5">
            <label
              htmlFor={`manage-job-title-${job.id}`}
              className={`block text-xs font-semibold ${
                isLight ? 'text-slate-700' : 'text-zinc-200'
              }`}
            >
              Job Title / Role
            </label>
            <input
              id={`manage-job-title-${job.id}`}
              type="text"
              maxLength={80}
              value={titleInput}
              onChange={(e) => applyTitle(e.target.value)}
              className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-amber-500 focus:outline-none ${
                isLight
                  ? 'border-slate-300 bg-white text-slate-900'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-100'
              }`}
            />
          </div>

          {/* Editable Monthly Salary Range */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor={`manage-job-min-salary-${job.id}`}
                className={`block text-xs font-semibold ${
                  isLight ? 'text-slate-700' : 'text-zinc-200'
                }`}
              >
                Min Monthly Salary (IDR)
              </label>
              <input
                id={`manage-job-min-salary-${job.id}`}
                type="number"
                min="0"
                step="100000"
                value={minSalaryInput}
                onChange={(e) =>
                  applySalaryRange(e.target.value, maxSalaryInput)
                }
                className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-amber-500 focus:outline-none ${
                  isLight
                    ? 'border-slate-300 bg-white text-slate-900'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-100'
                }`}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`manage-job-max-salary-${job.id}`}
                className={`block text-xs font-semibold ${
                  isLight ? 'text-slate-700' : 'text-zinc-200'
                }`}
              >
                Max Monthly Salary (IDR)
              </label>
              <input
                id={`manage-job-max-salary-${job.id}`}
                type="number"
                min="0"
                step="100000"
                value={maxSalaryInput}
                onChange={(e) =>
                  applySalaryRange(minSalaryInput, e.target.value)
                }
                className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-amber-500 focus:outline-none ${
                  isLight
                    ? 'border-slate-300 bg-white text-slate-900'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-100'
                }`}
              />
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
                {job.position3D
                  ? `X ${job.position3D.x.toFixed(2)}, Z ${job.position3D.z.toFixed(2)}`
                  : 'Auto Grid (drag miner in 3D to move)'}
              </span>
            </div>

            {job.position3D && (
              <button
                type="button"
                onClick={() => onResetPosition(job.id)}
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
              Delete Job
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onDeleteJob(job.id);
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
            className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-300"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
