import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDatabasePool } from "../_lib/db.js";
import { encryptToken } from "../_lib/token-crypto.js";
import {
  buildCookie,
  clearOAuthStateCookie,
  createAgencySession,
  readOAuthStateCookie,
  verifyOAuthState,
} from "../_lib/session.js";

interface HighLevelTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  userType?: string;
  companyId?: string;
}

function fail(res: VercelResponse, reason: string): void {
  res.redirect(302, `/?connection_error=${encodeURIComponent(reason)}`);
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store");
  const secure = process.env.NODE_ENV === "production";
  res.setHeader("Set-Cookie", clearOAuthStateCookie(secure));

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ ok: false, error: "Method not allowed" });
    return;
  }

  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const nonce = readOAuthStateCookie(req);

  if (!code || !state || !nonce || !verifyOAuthState(state, nonce)) {
    fail(res, "oauth_state_invalid");
    return;
  }

  const { GHL_CLIENT_ID, GHL_CLIENT_SECRET, GHL_REDIRECT_URI } = process.env;
  if (!GHL_CLIENT_ID || !GHL_CLIENT_SECRET || !GHL_REDIRECT_URI) {
    fail(res, "oauth_not_configured");
    return;
  }

  try {
    const tokenBody = new URLSearchParams({
      client_id: GHL_CLIENT_ID,
      client_secret: GHL_CLIENT_SECRET,
      grant_type: "authorization_code",
      code,
      user_type: "Company",
      redirect_uri: GHL_REDIRECT_URI,
    });

    const tokenResponse = await fetch("https://services.leadconnectorhq.com/oauth/token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: tokenBody.toString(),
    });

    if (!tokenResponse.ok) {
      console.error("[api/ghl/callback] HighLevel token exchange failed", tokenResponse.status);
      fail(res, "token_exchange_failed");
      return;
    }

    const tokens = await tokenResponse.json() as HighLevelTokenResponse;
    if (
      !tokens.access_token ||
      !tokens.refresh_token ||
      !tokens.companyId ||
      tokens.userType !== "Company"
    ) {
      fail(res, "agency_level_access_required");
      return;
    }

    const pool = getDatabasePool();
    const client = await pool.connect();
    let agencyId = "";
    let connectionId = "";

    try {
      await client.query("BEGIN");
      const agency = await client.query<{ id: string }>(
        `INSERT INTO app.agencies (owner_id, name)
         VALUES ($1, 'My Agency')
         ON CONFLICT (owner_id, name)
         DO UPDATE SET updated_at = now()
         RETURNING id`,
        [`ghl:${tokens.companyId}`],
      );
      agencyId = agency.rows[0].id;

      const connection = await client.query<{ id: string }>(
        `INSERT INTO app.ghl_connections
          (agency_id, company_id, access_token_ciphertext, refresh_token_ciphertext,
           token_expires_at, scopes, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'connected')
         RETURNING id`,
        [
          agencyId,
          tokens.companyId,
          encryptToken(tokens.access_token),
          encryptToken(tokens.refresh_token),
          new Date(Date.now() + Math.max(0, tokens.expires_in ?? 0) * 1000),
          (tokens.scope ?? "").split(" ").filter(Boolean),
        ],
      );
      connectionId = connection.rows[0].id;
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    const session = createAgencySession(agencyId, connectionId);
    res.setHeader("Set-Cookie", [
      clearOAuthStateCookie(secure),
      buildCookie("agency_session", session, {
        path: "/",
        maxAge: 30 * 24 * 60 * 60,
        secure,
      }),
    ]);
    res.redirect(302, "/?connected=1");
  } catch {
    console.error("[api/ghl/callback] OAuth callback processing failed");
    fail(res, "connection_setup_failed");
  }
}
