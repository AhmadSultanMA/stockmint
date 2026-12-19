# StockMint 3D

Gamified 3D dividend-yield visualizer built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Prisma + PostgreSQL**, and **React Three Fiber**.

## Architecture (Hybrid Storage)

StockMint 3D separates shared market data from personal portfolio state:

- **Shared Database (`DailyQuote` via Prisma + PostgreSQL):** Caches once-daily stock quotes, native-to-IDR FX rates, dividend yield percentages, and refresh metadata (`fetchedAt`, `nextRefreshAt`, `source`).
- **Browser `localStorage` (`stockmint3d:state:v1`):** Stores personal user holdings, manual price/yield overrides, demo mode preference, and the client-side daily quote snapshot. Live per-second IDR dividend counters accumulate entirely on the client with zero API polling.
- **Offline / DB Fallback:** If PostgreSQL is unreachable locally, the quote service trips a 30-second circuit breaker and serves deterministic fallback/in-memory cache records so the UI remains usable.

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in `DATABASE_URL` and a strong `CRON_SECRET` (minimum 16 characters in production).

3. **Validate, generate, and push Prisma schema:**
   ```bash
   npm run db:validate
   npm run db:generate
   npm run db:push
   ```

4. **Run the development server:**
   ```bash
   npm run dev
   ```

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js dev server |
| `npm run build` | Build production bundle |
| `npm run start` | Start production server |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run TypeScript check (`tsc --noEmit`) |
| `npm run db:validate` | Validate `prisma/schema.prisma` |
| `npm run db:generate` | Generate Prisma Client |
| `npm run db:push` | Push schema to PostgreSQL |

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string for the shared `DailyQuote` table. |
| `CRON_SECRET` | Yes (prod) | Secret protecting `/api/cron/daily-quotes` (min 16 chars in production; fail-closed `503` if missing or placeholder). |
| `DEFAULT_USD_TO_IDR` | No | Fallback USD/IDR rate when live FX lookup fails (example: `18400`). |
| `QUOTE_CACHE_TTL_HOURS` | No | Hours before a cached quote is eligible for refresh (default `24`, clamped `1`–`168`). |
| `FINNHUB_API_KEY` | No | Optional server-only quote API key (first in upstream chain for US tickers). |
| `ALPHA_VANTAGE_API_KEY` | No | Optional server-only quote API key (second in upstream chain). |
| `EXCHANGERATE_API_KEY` | No | Optional server-only FX API key (falls back to `open.er-api.com` and `DEFAULT_USD_TO_IDR`). |

## API Reference

### `GET /api/quotes?symbols=BBCA.JK,AAPL`
Public, DB-first 24h cached quote lookup.
- Never triggers unthrottled upstream API calls.
- Accepts up to 50 comma-separated tickers; invalid symbols are returned in `meta.invalid`.
- Missing or expired tickers return cached/fallback data and are queued for the next scheduled daily sync (`meta.queuedForSync` / `meta.staleSymbols`).
- Response cache header: `public, s-maxage=300, stale-while-revalidate=3600`.

### `GET / POST /api/cron/daily-quotes`
Protected batch quote & FX updater for scheduled daily refreshes.
- **Auth:** Requires `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret: <CRON_SECRET>`.
- Returns `401` on invalid/missing secret and `503` in production if `CRON_SECRET` is unset, too short, or still a placeholder.
- **24h TTL Guard:** Fresh `live` records are skipped (`skippedFresh`) unless `force=true` is passed.
- **POST body (optional):** `{ "symbols": ["BBCA.JK", "AAPL"], "force": false }`.
- **GET query (optional):** `?symbols=BBCA.JK,AAPL&force=true`.

## Local-First Holdings, Overrides & Backups

- **No Login Required:** All holdings live exclusively in your browser's `localStorage`.
- **Share Multipliers:**
  - `IDX`: default `100` shares per lot (auto-appends `.JK` to ticker if omitted).
  - `US` / `GLOBAL`: default `1` share per unit.
- **Manual Price & Yield Overrides:** Open the **Holdings** drawer to set optional `Manual Price (IDR)` or `Manual Yield (%)` per holding—useful for unlisted tickers, missing free-tier dividend yields (`0%`), or custom assumptions. Overrides take precedence over daily cached quotes and display a `Manual` badge.
- **JSON Export / Import / Reset:** Use the drawer footer to download a versioned JSON backup (`stockmint-holdings-YYYY-MM-DD.json`), restore from a validated backup file, or clear all local holdings (2-step confirmation).

## Deployment & Daily Cron

`vercel.json` configures a daily cron job that invokes `/api/cron/daily-quotes` at **01:00 UTC (08:00 WIB)**:

```json
{
  "crons": [
    {
      "path": "/api/cron/daily-quotes",
      "schedule": "0 1 * * *"
    }
  ]
}
```

When deploying to Vercel (or another host with scheduled webhooks):
1. Provision a PostgreSQL database and set `DATABASE_URL`.
2. Set `CRON_SECRET` to a random 32-byte hex string (Vercel Cron sends it automatically as `Authorization: Bearer <CRON_SECRET>`).
3. Run `npm run db:push` against the production database.
4. Optionally trigger an initial seed via `POST /api/cron/daily-quotes` with the Bearer header.

## Level Tiers (IDR Equity)

| Level | Name | Equity Range (IDR) |
| --- | --- | --- |
| Lv.1 | Starter Press | `< Rp 1,000,000` |
| Lv.2 | Bronze Mint | `Rp 1,000,000 – Rp 9,999,999` |
| Lv.3 | Silver Foundry | `Rp 10,000,000 – Rp 49,999,999` |
| Lv.4 | Gold Engine | `Rp 50,000,000 – Rp 249,999,999` |
| Lv.5 | Sovereign Vault | `>= Rp 250,000,000` |
