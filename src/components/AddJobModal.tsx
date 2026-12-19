'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { NewJobInput } from '@/lib/storage';
import {
  MONTHS_PER_YEAR,
  SECONDS_PER_YEAR,
  type SalaryBasis,
  type ThemeMode,
} from '@/lib/types';
import { formatIDR } from '@/lib/yield-math';

export interface AddJobModalProps {
  isOpen: boolean;
  onClose: () => void;
  salaryBasis: SalaryBasis;
  theme: ThemeMode;
  onAddJob: (input: NewJobInput) => void;
}

export function AddJobModal({
  isOpen,
  onClose,
  salaryBasis,
  theme,
  onAddJob,
}: AddJobModalProps) {
  const [title, setTitle] = useState('');
  const [minSalaryInput, setMinSalaryInput] = useState('8000000');
  const [maxSalaryInput, setMaxSalaryInput] = useState('12000000');
  const [error, setError] = useState<string | null>(null);
  const isLight = theme === 'light';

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

  const preview = useMemo(() => {
    const rawMin = Number(minSalaryInput);
    const rawMax = Number(maxSalaryInput);
    const min = Number.isFinite(rawMin) && rawMin >= 0 ? rawMin : 0;
    const max = Number.isFinite(rawMax) && rawMax >= 0 ? rawMax : min;
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    const mid = (lo + hi) / 2;
    const activeMonthly =
      salaryBasis === 'min' ? lo : salaryBasis === 'max' ? hi : mid;
    const annualIDR = activeMonthly * MONTHS_PER_YEAR;
    const perSecondIDR = annualIDR / SECONDS_PER_YEAR;
    return { lo, hi, mid, activeMonthly, annualIDR, perSecondIDR };
  }, [minSalaryInput, maxSalaryInput, salaryBasis]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const cleanedTitle = title.trim();
    if (!cleanedTitle) {
      setError('Enter a job title or role (e.g. Software Engineer).');
      return;
    }

    const minVal = Number(minSalaryInput);
    const maxVal = Number(maxSalaryInput);
    if (!Number.isFinite(minVal) || minVal < 0) {
      setError('Minimum monthly salary must be 0 or greater.');
      return;
    }
    if (!Number.isFinite(maxVal) || maxVal <= 0) {
      setError('Maximum monthly salary must be greater than 0.');
      return;
    }
    if (maxVal < minVal) {
      setError('Maximum monthly salary must be greater than or equal to minimum salary.');
      return;
    }

    onAddJob({
      title: cleanedTitle,
      minSalaryIDR: minVal,
      maxSalaryIDR: maxVal,
    });
    setTitle('');
    setMinSalaryInput('8000000');
    setMaxSalaryInput('12000000');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add Job Role"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <form
        onSubmit={handleSubmit}
        className={`flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border shadow-2xl transition-colors ${
          isLight
            ? 'border-slate-200 bg-white text-slate-900'
            : 'border-zinc-800 bg-zinc-950 text-zinc-100'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between border-b px-5 py-4 ${
            isLight ? 'border-slate-200' : 'border-zinc-800'
          }`}
        >
          <div>
            <h2 className="text-base font-semibold tracking-tight">
              Add Job (3D Rock Miner)
            </h2>
            <p
              className={`text-xs ${
                isLight ? 'text-slate-500' : 'text-zinc-400'
              }`}
            >
              Spawns a 3D worker mining an ore rock node at your monthly IDR salary rate
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add job modal"
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
              isLight
                ? 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600'
            }`}
          >
            Close
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="space-y-1.5">
            <label
              htmlFor="add-job-title"
              className={`block text-xs font-semibold ${
                isLight ? 'text-slate-700' : 'text-zinc-200'
              }`}
            >
              Job Title / Role
            </label>
            <input
              id="add-job-title"
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Frontend Engineer, UI Designer, Freelance Dev…"
              autoFocus
              className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-amber-500 focus:outline-none ${
                isLight
                  ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-100 placeholder:text-zinc-500'
              }`}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="add-job-min-salary"
                className={`block text-xs font-semibold ${
                  isLight ? 'text-slate-700' : 'text-zinc-200'
                }`}
              >
                Min Monthly Salary (IDR)
              </label>
              <input
                id="add-job-min-salary"
                type="number"
                min="0"
                step="100000"
                value={minSalaryInput}
                onChange={(e) => setMinSalaryInput(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-amber-500 focus:outline-none ${
                  isLight
                    ? 'border-slate-300 bg-white text-slate-900'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-100'
                }`}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="add-job-max-salary"
                className={`block text-xs font-semibold ${
                  isLight ? 'text-slate-700' : 'text-zinc-200'
                }`}
              >
                Max Monthly Salary (IDR)
              </label>
              <input
                id="add-job-max-salary"
                type="number"
                min="0"
                step="100000"
                value={maxSalaryInput}
                onChange={(e) => setMaxSalaryInput(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-amber-500 focus:outline-none ${
                  isLight
                    ? 'border-slate-300 bg-white text-slate-900'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-100'
                }`}
              />
            </div>
          </div>

          {/* Live Salary Drip Preview */}
          <div
            className={`rounded-xl border p-3.5 text-xs ${
              isLight
                ? 'border-amber-200 bg-amber-50/70'
                : 'border-amber-500/25 bg-amber-950/20'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`font-semibold ${
                  isLight ? 'text-amber-900' : 'text-amber-200'
                }`}
              >
                Estimated Active Mining Output ({salaryBasis.toUpperCase()} view)
              </span>
              <span
                className={`font-mono text-[11px] ${
                  isLight ? 'text-amber-700' : 'text-amber-300/80'
                }`}
              >
                Midpoint: {formatIDR(preview.mid, { compact: true })}/mo
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono tabular-nums">
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Active Monthly
                </span>
                <span className="font-semibold">
                  {formatIDR(preview.activeMonthly, { compact: true })}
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
                  {formatIDR(preview.annualIDR, { compact: true })}/yr
                </span>
              </div>
              <div>
                <span
                  className={`block font-sans text-[10px] ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  Drip Rate
                </span>
                <span
                  className={`font-semibold ${
                    isLight ? 'text-amber-700' : 'text-amber-200'
                  }`}
                >
                  +{formatIDR(preview.perSecondIDR, {
                    decimals: preview.perSecondIDR < 1 ? 3 : 2,
                  })}
                  /s
                </span>
              </div>
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className={`rounded-lg border px-3 py-2 text-xs ${
                isLight
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
              }`}
            >
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div
          className={`flex items-center justify-end gap-2 border-t px-5 py-3.5 ${
            isLight
              ? 'border-slate-200 bg-slate-50'
              : 'border-zinc-800 bg-zinc-950/90'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium ${
              isLight
                ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
                : 'border-zinc-700 text-zinc-300 hover:border-zinc-500'
            }`}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-300"
          >
            Spawn 3D Miner
          </button>
        </div>
      </form>
    </div>
  );
}
