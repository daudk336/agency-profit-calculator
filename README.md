# Agency Profitability Calculator

A React + Vite + TypeScript dashboard for agency revenue, usage costs, overhead, and net profitability.

## Backend architecture

- **Frontend:** Vite/React dashboard.
- **API:** Vercel Node.js Functions under `api/`.
- **Database:** Neon PostgreSQL, using a pooled server-side connection.
- **HighLevel:** Marketplace OAuth Authorization Code flow, agency-level token storage, and read-only scopes.
- **Token security:** OAuth access and refresh tokens are encrypted with AES-256-GCM before they are written to Neon. OAuth state and the agency session cookie are HMAC-signed.

## Environment variables

Set these as server-side Vercel environment variables. Never use a `VITE_` prefix for secrets.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Pooled Neon PostgreSQL connection string |
| `GHL_TOKEN_ENCRYPTION_KEY` | 32-byte hex key for AES-256-GCM token encryption |
| `SESSION_SECRET` | 32-byte hex key for OAuth state and session signing |
| `GHL_CLIENT_ID` | HighLevel Marketplace app client ID |
| `GHL_CLIENT_SECRET` | HighLevel Marketplace app client secret |
| `GHL_REDIRECT_URI` | Exact OAuth callback URL: `https://agency-profit-calculator-daudk336-gmailcoms-projects.vercel.app/api/ghl/callback` |

A local variable-name template is provided in `.env.example`. Do not commit actual values.

## HighLevel Marketplace app setup

Create a **Private** Marketplace app for initial testing. Configure the exact redirect URL above and request only:

- `locations.readonly`
- `wallet.readonly`

The connection flow requests an agency-level (`Company`) token. The dashboard needs this for agency-wide location discovery and per-location wallet usage reporting.

Add `GHL_CLIENT_ID` and `GHL_CLIENT_SECRET` as encrypted Vercel environment variables. Do not paste the client secret into source code or the browser.

## API routes

- `GET /api/health` — checks server-side Neon connectivity without returning database details.
- `GET /api/ghl/connect` — begins HighLevel OAuth with a signed, short-lived state value.
- `GET /api/ghl/callback` — validates OAuth state, exchanges the code, encrypts tokens, and creates an HttpOnly agency session.
- `GET /api/ghl/status` — returns the connection state for the current signed session.

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Populate local secrets in `.env.local` only. Vite does not expose server-only variables to browser code unless they use the `VITE_` prefix.

## Current limitations

- The OAuth callback and secure token persistence are implemented, but a live HighLevel connection still requires the Marketplace client credentials and exact redirect URL to be configured.
- Automatic location and wallet-usage synchronization is the next backend step. Do not treat the current manual client-entry table as synced GHL data yet.
- The current signed session is browser-scoped. A production SaaS rollout will need a full account recovery/login flow before opening the app to multiple users.
