'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { getLevelTier } from '@/lib/levels';
import type { NewHoldingInput } from '@/lib/storage';
import {
  DEFAULT_SHARES_PER_LOT,
  SECONDS_PER_YEAR,
  type DailyQuoteDTO,
  type Market,
  type ThemeMode,
} from '@/lib/types';
import { formatIDR } from '@/lib/yield-math';

export interface AddHoldingModalProps {
  isOpen: boolean;
  onClose: () => void;
  catalogQuotes: readonly DailyQuoteDTO[];
  isLoadingCatalog: boolean;
  theme: ThemeMode;
  onAddHolding: (input: NewHoldingInput, selectedQuote: DailyQuoteDTO) => void;
  onDeleteCatalogQuote: (
    symbol: string,
    password: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
}

function inferMarket(symbol: string): Market {
  if (symbol.endsWith('.JK')) {
    return 'IDX';
  }
  return 'US';
}

export function AddHoldingModal({
  isOpen,
  onClose,
  catalogQuotes,
  isLoadingCatalog,
  theme,
  onAddHolding,
  onDeleteCatalogQuote,
}: AddHoldingModalProps) {
  const [marketFilter, setMarketFilter] = useState<'ALL' | 'IDX' | 'US'>('ALL');
  const [search, setSearch] = useState('');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('');
  const [quantity, setQuantity] = useState('10');
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteFeedback, setDeleteFeedback] = useState<{
    tone: 'ok' | 'error';
    message: string;
  } | null>(null);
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

  const filteredQuotes = useMemo(() => {
    const q = search.trim().toUpperCase();
    return catalogQuotes.filter((item) => {
      const m = inferMarket(item.symbol);
      if (marketFilter === 'IDX' && m !== 'IDX') {
        return false;
      }
      if (marketFilter === 'US' && m !== 'US') {
        return false;
      }
      if (q && !item.symbol.includes(q)) {
        return false;
      }
      return true;
    });
  }, [catalogQuotes, marketFilter, search]);

  const selectedQuote = useMemo(() => {
    if (selectedSymbol) {
      const found = catalogQuotes.find((q) => q.symbol === selectedSymbol);
      if (found) {
        return found;
      }
    }
    return filteredQuotes[0] ?? null;
  }, [catalogQuotes, filteredQuotes, selectedSymbol]);

  const selectedMarket: Market = selectedQuote
    ? inferMarket(selectedQuote.symbol)
    : 'IDX';
  const sharesPerLot = DEFAULT_SHARES_PER_LOT[selectedMarket];

  const preview = useMemo(() => {
    const qtyNum = Number(quantity);
    const validQty = Number.isFinite(qtyNum) && qtyNum >= 0 ? qtyNum : 0;
    const shares = validQty * sharesPerLot;
    const priceIDR = selectedQuote?.priceIDR ?? 0;
    const yieldPct = selectedQuote?.dividendYieldPct ?? 0;
    const equityIDR = shares * priceIDR;
    const annualDividendIDR = equityIDR * (yieldPct / 100);
    const perSecondIDR = annualDividendIDR / SECONDS_PER_YEAR;
    const tier = getLevelTier(equityIDR);
    return {
      shares,
      priceIDR,
      yieldPct,
      equityIDR,
      annualDividendIDR,
      perSecondIDR,
      tier,
    };
  }, [quantity, sharesPerLot, selectedQuote]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!selectedQuote) {
      setError('Please select a ticker from the daily stock list.');
      return;
    }

    const qtyNum = Number(quantity);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setError(
        selectedMarket === 'IDX'
          ? 'Lots must be greater than 0.'
          : 'Shares must be greater than 0.'
      );
      return;
    }

    onAddHolding(
      {
        ticker: selectedQuote.symbol,
        market: selectedMarket,
        lots: qtyNum,
        sharesPerLot,
      },
      selectedQuote
    );
    setQuantity('10');
    setSearch('');
    setSelectedSymbol('');
    onClose();
  };

  const handleConfirmDeleteQuote = async () => {
    if (!deleteTarget) {
      return;
    }
    if (!deletePassword.trim()) {
      setDeleteFeedback({
        tone: 'error',
        message: 'Enter the delete password from .env.',
      });
      return;
    }

    setIsDeleting(true);
    setDeleteFeedback(null);
    const res = await onDeleteCatalogQuote(deleteTarget, deletePassword);
    setIsDeleting(false);

    if (res.ok) {
      const removed = deleteTarget;
      if (selectedSymbol === removed) {
        setSelectedSymbol('');
      }
      setDeleteTarget(null);
      setDeletePassword('');
      setDeleteFeedback({
        tone: 'ok',
        message: `Deleted ${removed} from the daily quote list.`,
      });
    } else {
      setDeleteFeedback({
        tone: 'error',
        message: res.error,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add Stock Holding"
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
              Add Holding
            </h2>
            <p
              className={`text-xs ${
                isLight ? 'text-slate-500' : 'text-zinc-400'
              }`}
            >
              Price &amp; dividend yield load automatically from daily API quotes
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add holding modal"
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
          {/* Market Filter + Search */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'ALL', label: 'All Markets' },
                  { id: 'IDX', label: 'IDX (100/lot)' },
                  { id: 'US', label: 'US (Shares)' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMarketFilter(tab.id)}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                    marketFilter === tab.id
                      ? isLight
                        ? 'border-emerald-600/50 bg-emerald-100 text-emerald-800'
                        : 'border-emerald-500/60 bg-emerald-500/20 text-emerald-100'
                      : isLight
                        ? 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ticker (e.g. BBCA, BBRI, AAPL, SCHD)…"
              aria-label="Search ticker"
              className={`w-full rounded-lg border px-3 py-2 font-mono text-sm uppercase focus:border-emerald-500 focus:outline-none ${
                isLight
                  ? 'border-slate-300 bg-white text-slate-900 placeholder:normal-case placeholder:text-slate-400'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-100 placeholder:normal-case placeholder:text-zinc-500'
              }`}
            />
          </div>

          {/* Selectable List from Daily API Quotes */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span
                className={`font-semibold uppercase tracking-wider ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                Available Daily Quotes ({filteredQuotes.length})
              </span>
              {isLoadingCatalog && (
                <span className="font-mono text-emerald-500">Loading…</span>
              )}
            </div>

            <div
              role="listbox"
              aria-label="Daily stock quote list"
              className={`max-h-52 space-y-1 overflow-y-auto rounded-xl border p-1.5 ${
                isLight
                  ? 'border-slate-200 bg-slate-50/70'
                  : 'border-zinc-800 bg-zinc-900/50'
              }`}
            >
              {filteredQuotes.length === 0 ? (
                <p
                  className={`py-6 text-center text-xs ${
                    isLight ? 'text-slate-500' : 'text-zinc-500'
                  }`}
                >
                  No matching ticker in the daily quote list.
                </p>
              ) : (
                filteredQuotes.map((item) => {
                  const isActive = selectedQuote?.symbol === item.symbol;
                  const market = inferMarket(item.symbol);
                  return (
                    <div
                      key={item.symbol}
                      role="option"
                      aria-selected={isActive}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 transition ${
                        isActive
                          ? isLight
                            ? 'border-emerald-500 bg-emerald-50 text-slate-900'
                            : 'border-emerald-500/70 bg-emerald-950/40 text-zinc-50'
                          : isLight
                            ? 'border-transparent bg-white text-slate-800 hover:border-slate-200'
                            : 'border-transparent bg-zinc-950/70 text-zinc-200 hover:border-zinc-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSymbol(item.symbol)}
                        className="flex flex-1 items-center justify-between gap-2 text-left focus:outline-none"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-bold">
                            {item.symbol}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              isLight
                                ? 'bg-slate-200 text-slate-700'
                                : 'bg-zinc-800 text-zinc-300'
                            }`}
                          >
                            {market}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                              item.source === 'live'
                                ? isLight
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-emerald-500/20 text-emerald-300'
                                : isLight
                                  ? 'bg-slate-100 text-slate-500'
                                  : 'bg-zinc-800 text-zinc-400'
                            }`}
                          >
                            {item.source}
                          </span>
                        </div>

                        <div className="text-right font-mono text-xs tabular-nums">
                          <div className="font-semibold">
                            {formatIDR(item.priceIDR)}
                          </div>
                          <div
                            className={`text-[10px] ${
                              isLight ? 'text-emerald-700' : 'text-emerald-300'
                            }`}
                          >
                            Yield {item.dividendYieldPct.toFixed(2)}%
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDeleteTarget(item.symbol);
                          setDeletePassword('');
                          setDeleteFeedback(null);
                        }}
                        aria-label={`Delete ${item.symbol} from list`}
                        title={`Delete ${item.symbol}`}
                        className={`shrink-0 rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                          isLight
                            ? 'border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100'
                            : 'border-rose-500/30 bg-rose-950/30 text-rose-300 hover:bg-rose-950/60'
                        }`}
                      >
                        Delete
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {deleteTarget && (
              <div
                className={`space-y-2 rounded-xl border p-3 ${
                  isLight
                    ? 'border-rose-300 bg-rose-50/80'
                    : 'border-rose-500/40 bg-rose-950/30'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold ${
                      isLight ? 'text-rose-800' : 'text-rose-200'
                    }`}
                  >
                    Delete <span className="font-mono">{deleteTarget}</span> from list
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteTarget(null);
                      setDeletePassword('');
                      setDeleteFeedback(null);
                    }}
                    className={`text-[11px] ${
                      isLight
                        ? 'text-slate-600 hover:text-slate-900'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Cancel
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleConfirmDeleteQuote();
                      }
                    }}
                    placeholder="Enter delete password…"
                    aria-label="Delete password"
                    autoFocus
                    className={`w-full rounded-lg border px-3 py-1.5 text-xs focus:border-rose-500 focus:outline-none ${
                      isLight
                        ? 'border-rose-300 bg-white text-slate-900'
                        : 'border-rose-500/40 bg-zinc-950 text-zinc-100'
                    }`}
                  />
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => void handleConfirmDeleteQuote()}
                    className="shrink-0 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-60"
                  >
                    {isDeleting ? 'Checking…' : 'Confirm'}
                  </button>
                </div>
              </div>
            )}

            {deleteFeedback && (
              <p
                role="status"
                className={`rounded-lg border px-3 py-1.5 text-xs ${
                  deleteFeedback.tone === 'ok'
                    ? isLight
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                      : 'border-emerald-500/30 bg-emerald-950/40 text-emerald-200'
                    : isLight
                      ? 'border-rose-300 bg-rose-50 text-rose-700'
                      : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
                }`}
              >
                {deleteFeedback.message}
              </p>
            )}
          </div>

          {/* Quantity Input ONLY — zero manual price/yield inputs */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="add-holding-qty"
                className={`text-xs font-semibold ${
                  isLight ? 'text-slate-700' : 'text-zinc-200'
                }`}
              >
                {selectedMarket === 'IDX'
                  ? 'Lots (1 lot = 100 shares)'
                  : 'Shares'}
              </label>
              <span
                className={`font-mono text-xs tabular-nums ${
                  isLight ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                = {preview.shares.toLocaleString('id-ID')} shares
              </span>
            </div>

            <input
              id="add-holding-qty"
              type="number"
              step="any"
              min="0"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className={`w-full rounded-lg border px-3 py-2 font-mono text-sm tabular-nums focus:border-emerald-500 focus:outline-none ${
                isLight
                  ? 'border-slate-300 bg-white text-slate-900'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-100'
              }`}
            />
          </div>

          {/* Automatic Calculation Preview */}
          {selectedQuote && (
            <div
              className={`rounded-xl border p-3 text-xs ${
                isLight
                  ? 'border-slate-200 bg-slate-50'
                  : 'border-zinc-800 bg-zinc-900/60'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-bold">
                  {selectedQuote.symbol}
                </span>
                <span
                  className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    borderColor: `${preview.tier.accent}77`,
                    backgroundColor: isLight
                      ? `${preview.tier.color}1A`
                      : `${preview.tier.color}33`,
                    color: isLight ? preview.tier.color : preview.tier.accent,
                  }}
                >
                  Lv.{preview.tier.level} {preview.tier.name}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 font-mono tabular-nums">
                <div>
                  <span
                    className={`block font-sans text-[10px] ${
                      isLight ? 'text-slate-500' : 'text-zinc-400'
                    }`}
                  >
                    Est. Equity
                  </span>
                  <span className="font-semibold">
                    {formatIDR(preview.equityIDR, { compact: true })}
                  </span>
                </div>
                <div>
                  <span
                    className={`block font-sans text-[10px] ${
                      isLight ? 'text-slate-500' : 'text-zinc-400'
                    }`}
                  >
                    Dividend / yr
                  </span>
                  <span
                    className={`font-semibold ${
                      isLight ? 'text-emerald-700' : 'text-emerald-300'
                    }`}
                  >
                    {formatIDR(preview.annualDividendIDR, { compact: true })}
                  </span>
                </div>
                <div>
                  <span
                    className={`block font-sans text-[10px] ${
                      isLight ? 'text-slate-500' : 'text-zinc-400'
                    }`}
                  >
                    Yield Rate
                  </span>
                  <span className="font-semibold">
                    {preview.yieldPct.toFixed(2)}%
                  </span>
                </div>
              </div>
            </div>
          )}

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
              : 'border-zinc-800 bg-zinc-950'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`rounded-lg border px-3.5 py-2 text-xs font-medium ${
              isLight
                ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500'
            }`}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!selectedQuote}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Add Machine
          </button>
        </div>
      </form>
    </div>
  );
}
