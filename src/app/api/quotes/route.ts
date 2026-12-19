import { NextRequest, NextResponse } from 'next/server';
import {
  getQuotesForSymbols,
  listCatalogQuotes,
  parseAndValidateSymbols,
} from '@/lib/quotes-service';

export const dynamic = 'force-dynamic';

/**
 * Public DB-first 24h cached quote lookup:
 * - `GET /api/quotes?catalog=1` — list all tickers available from the daily cache
 * - `GET /api/quotes?symbols=BBCA.JK,AAPL` — fetch specific tickers
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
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
