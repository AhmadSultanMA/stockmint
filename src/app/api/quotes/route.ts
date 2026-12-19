import { createHash, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  deleteQuoteSymbol,
  getQuotesForSymbols,
  listCatalogQuotes,
  parseAndValidateSymbols,
  searchAllTickers,
} from '@/lib/quotes-service';

export const dynamic = 'force-dynamic';

function safeSecretEquals(provided: string, expected: string): boolean {
  const providedDigest = createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * Public DB-first 24h cached quote lookup:
 * - `GET /api/quotes?catalog=1` — list all tickers available from the daily cache
 * - `GET /api/quotes?symbols=BBCA.JK,AAPL` — fetch specific tickers
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const searchQuery = request.nextUrl.searchParams.get('search');
  if (searchQuery !== null) {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      return NextResponse.json(
        { results: [] },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    try {
      const results = await searchAllTickers(trimmed);
      return NextResponse.json(
        { results },
        {
          status: 200,
          headers: {
            'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
          },
        }
      );
    } catch {
      return NextResponse.json(
        { results: [], error: 'Ticker search unavailable.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  }

  const catalogParam = request.nextUrl.searchParams.get('catalog');
  if (catalogParam === '1' || catalogParam === 'true') {
    try {
      const catalog = await listCatalogQuotes();
      return NextResponse.json(
        {
          items: catalog.items,
          meta: {
            count: catalog.items.length,
            storage: catalog.storage,
            respondedAt: new Date().toISOString(),
          },
        },
        {
          status: 200,
          headers: {
            'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600',
          },
        }
      );
    } catch {
      return NextResponse.json(
        { error: 'Failed to load daily quote catalog.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  }

  const rawSymbols = request.nextUrl.searchParams.get('symbols');
  const { valid, invalid } = parseAndValidateSymbols(rawSymbols);

  if (valid.length === 0) {
    return NextResponse.json(
      {
        error:
          'Query parameter "symbols" with at least one valid ticker is required (e.g. ?symbols=BBCA.JK,AAPL).',
        invalid,
      },
      { status: 400 }
    );
  }

  try {
    const result = await getQuotesForSymbols(valid);

    return NextResponse.json(
      {
        quotes: result.quotes,
        items: result.items,
        meta: {
          requested: valid,
          invalid,
          count: result.items.length,
          staleSymbols: result.staleSymbols,
          queuedForSync: result.queuedForSync,
          storage: result.storage,
          respondedAt: new Date().toISOString(),
        },
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600',
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: 'Failed to retrieve daily quotes.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

/**
 * Password-protected quote catalog deletion:
 * `DELETE /api/quotes` with JSON body `{ "symbol": "JDSFDSF.JK", "password": "..." }`
 * Verified strictly server-side against `process.env.DELETE_QUOTE_PASSWORD`.
 */
export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const configuredPassword = process.env.DELETE_QUOTE_PASSWORD?.trim();
  if (!configuredPassword) {
    return NextResponse.json(
      { error: 'DELETE_QUOTE_PASSWORD is not configured on the server.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let rawSymbol = '';
  let providedPassword = '';

  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.symbol === 'string') {
      rawSymbol = body.symbol;
    }
    if (typeof body.password === 'string') {
      providedPassword = body.password;
    }
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (!providedPassword || !safeSecretEquals(providedPassword, configuredPassword)) {
    return NextResponse.json(
      { error: 'Incorrect password.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { valid } = parseAndValidateSymbols(rawSymbol);
  const symbol = valid[0];
  if (!symbol) {
    return NextResponse.json(
      { error: 'A valid ticker symbol is required.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const result = await deleteQuoteSymbol(symbol);
    return NextResponse.json(
      { ok: true, symbol: result.symbol, storage: result.storage },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { error: 'Failed to delete ticker from daily quote catalog.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
