import { getDatabasePool } from "./db.js";
import { decryptToken, encryptToken } from "./token-crypto.js";

const API_BASE = "https://services.leadconnectorhq.com";
const API_VERSION = "v3";

interface ConnectionRow {
  id: string;
  agency_id: string;
  company_id: string;
  access_token_ciphertext: string;
  refresh_token_ciphertext: string | null;
  token_expires_at: Date | null;
  scopes: string[];
}

export interface GhlConnection {
  id: string;
  agencyId: string;
  companyId: string;
}

export async function getConnection(connectionId: string, agencyId: string): Promise<GhlConnection> {
  const result = await getDatabasePool().query<ConnectionRow>(
    `SELECT id, agency_id, company_id, access_token_ciphertext,
            refresh_token_ciphertext, token_expires_at, scopes
     FROM app.ghl_connections
     WHERE id = $1 AND agency_id = $2 AND status = 'connected'
     LIMIT 1`,
    [connectionId, agencyId],
  );
  const row = result.rows[0];
  if (!row || !row.company_id) throw new Error("ghl_connection_not_found");
  return { id: row.id, agencyId: row.agency_id, companyId: row.company_id };
}

/**
 * Refresh-token rotation is serialized with a row lock. HighLevel rotates the
 * refresh token, so parallel requests must never exchange the same token twice.
 */
export async function getFreshAccessToken(connectionId: string, agencyId: string): Promise<string> {
  const pool = getDatabasePool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<ConnectionRow>(
      `SELECT id, agency_id, company_id, access_token_ciphertext,
              refresh_token_ciphertext, token_expires_at, scopes
       FROM app.ghl_connections
       WHERE id = $1 AND agency_id = $2 AND status = 'connected'
       FOR UPDATE`,
      [connectionId, agencyId],
    );
    const row = result.rows[0];
    if (!row) throw new Error("ghl_connection_not_found");

    const expiresAt = row.token_expires_at ? new Date(row.token_expires_at).getTime() : 0;
    if (expiresAt > Date.now() + 120_000) {
      const accessToken = decryptToken(row.access_token_ciphertext);
      await client.query("COMMIT");
      return accessToken;
    }

    if (!row.refresh_token_ciphertext) throw new Error("ghl_reauthorization_required");
    const refreshToken = decryptToken(row.refresh_token_ciphertext);
    const body = new URLSearchParams({
      client_id: process.env.GHL_CLIENT_ID ?? "",
      client_secret: process.env.GHL_CLIENT_SECRET ?? "",
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
    if (!process.env.GHL_CLIENT_ID || !process.env.GHL_CLIENT_SECRET) {
      throw new Error("ghl_oauth_not_configured");
    }

    const response = await fetch("https://services.leadconnectorhq.com/oauth/token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!response.ok) {
      await client.query(
        "UPDATE app.ghl_connections SET last_error = $2, updated_at = now() WHERE id = $1",
        [connectionId, `token_refresh_http_${response.status}`],
      );
      throw new Error(response.status === 401 ? "ghl_reauthorization_required" : "ghl_token_refresh_failed");
    }

    const tokens = await response.json() as {
      access_token?: string; refresh_token?: string; expires_in?: number; scope?: string;
    };
    if (!tokens.access_token || !tokens.refresh_token) throw new Error("ghl_token_refresh_invalid_response");

    await client.query(
      `UPDATE app.ghl_connections
       SET access_token_ciphertext = $2,
           refresh_token_ciphertext = $3,
           token_expires_at = $4,
           scopes = CASE WHEN cardinality($5::text[]) > 0 THEN $5::text[] ELSE scopes END,
           last_error = NULL,
           updated_at = now()
       WHERE id = $1`,
      [
        connectionId,
        encryptToken(tokens.access_token),
        encryptToken(tokens.refresh_token),
        new Date(Date.now() + Math.max(0, tokens.expires_in ?? 0) * 1000),
        (tokens.scope ?? "").split(" ").filter(Boolean),
      ],
    );
    await client.query("COMMIT");
    return tokens.access_token;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* transaction may already be closed */ }
    const message = error instanceof Error ? error.message : "token_refresh_failed";
    try {
      await pool.query(
        "UPDATE app.ghl_connections SET last_error = $2, updated_at = now() WHERE id = $1",
        [connectionId, message.slice(0, 500)],
      );
    } catch { /* preserve the original refresh failure */ }
    throw error;
  } finally {
    client.release();
  }
}

export async function ghlGet<T>(path: string, accessToken: string, query?: Record<string, string>): Promise<T> {
  const url = new URL(path, API_BASE);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
      Version: API_VERSION,
    },
  });
  if (!response.ok) {
    const error = new Error(`ghl_api_http_${response.status}`);
    Object.assign(error, { status: response.status });
    throw error;
  }
  return await response.json() as T;
}
