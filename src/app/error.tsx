'use client';

import { useEffect } from 'react';

interface ErrorBoundaryProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AppError({ error, reset }: ErrorBoundaryProps) {
  useEffect(() => {
    console.error('StockMint 3D runtime error:', error);
  }, [error]);

  return (
    <main className="flex min-h-dvh w-screen items-center justify-center bg-zinc-950 p-6 text-zinc-100">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 text-center shadow-2xl">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/15 font-mono text-sm font-bold text-rose-300">
          !
        </div>
        <h1 className="mt-4 text-base font-semibold tracking-tight text-zinc-50">
          Something went wrong
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-zinc-400">
          StockMint 3D hit an unexpected rendering or state error. Your holdings
          are safely stored in browser <code className="font-mono text-zinc-300">localStorage</code>.
        </p>
        {error.digest && (
          <p className="mt-2 font-mono text-[11px] text-zinc-500">
            Error digest: {error.digest}
          </p>
        )}
        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-300"
          >
            Try Again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-400/50"
          >
            Reload Page
          </button>
        </div>
      </div>
    </main>
  );
}
