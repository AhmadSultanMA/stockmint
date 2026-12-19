import { createHash, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  parseAndValidateSymbols,
  refreshDailyQuotes,
} from '@/lib/quotes-service';

export const dynamic = 'force-dynamic';

const PLACEHOLDER_SECRET = 'replace-with-a-long-random-secret';

function safeSecretEquals(provided: string, expected: string): boolean {
  const providedDigest = createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

function extractProvidedSecret(request: NextRequest): string | null {
  const authHeader = request.headers.get('authorization');
  if (authHeader) {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match?.[1]) {
      return match[1].trim();
    }
  }

  const customHeader = request.headers.get('x-cron-secret');
  if (customHeader && customHeader.trim()) {
    return customHeader.trim();
  }

  return null;
}

function authorizeCronRequest(
  request: NextRequest
): { ok: true } | { ok: false; status: number; error: string } {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (
    !configuredSecret ||
    (isProd &&
      (configuredSecret === PLACEHOLDER_SECRET || configuredSecret.length < 16))
  ) {
    return {
      ok: false,
      status: 503,
      error: 'Cron secret is not configured on the server.',
    };
  }

  const provided = extractProvidedSecret(request);
  if (!provided || !safeSecretEquals(provided, configuredSecret)) {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized cron request.',
    };
  }

  return { ok: true };
}

/**
 * Vercel Cron / scheduled GET handler:
 * Requires `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret: <CRON_SECRET>`.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = authorizeCronRequest(request);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: auth.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const rawSymbols = request.nextUrl.searchParams.get('symbols');
  const force = request.nextUrl.searchParams.get('force') === 'true';
  const { valid } = parseAndValidateSymbols(rawSymbols);

  try {
    const summary = await refreshDailyQuotes({
      symbols: valid.length > 0 ? valid : undefined,
      force,
    });

    return NextResponse.json(
      { ok: true, ...summary },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Daily quote refresh failed.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

/**
 * Manual / webhook POST handler for batch daily quote updates:
 * Accepts optional JSON `{ "symbols": ["BBCA.JK", "AAPL"], "force": false }`.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const auth = authorizeCronRequest(request);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: auth.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let symbols: string[] | undefined;
  let force = false;

  try {
    const text = await request.text();
    if (text.trim()) {
      const body: unknown = JSON.parse(text);
      if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
        const record = body as Record<string, unknown>;
        if (
          typeof record.symbols === 'string' ||
          Array.isArray(record.symbols)
        ) {
          const parsed = parseAndValidateSymbols(
            record.symbols as string | string[]
          );
          if (parsed.valid.length > 0) {
            symbols = parsed.valid;
          }
        }
        if (typeof record.force === 'boolean') {
          force = record.force;
        }
      }
    }
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const summary = await refreshDailyQuotes({ symbols, force });

    return NextResponse.json(
      { ok: true, ...summary },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Daily quote refresh failed.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
