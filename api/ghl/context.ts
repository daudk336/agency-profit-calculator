import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDatabasePool } from "../_lib/db.js";
import { decryptHighLevelUserContext } from "../_lib/ghl-user-context.js";
import { createAgencySession } from "../_lib/session.js";

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ ok: false, error: "Method not allowed" });
    return;
  }

  const encryptedData = req.body && typeof req.body.encryptedData === "string"
    ? req.body.encryptedData
    : "";
  const sharedSecret = process.env.GHL_APP_SHARED_SECRET ?? "";

  if (!encryptedData || !sharedSecret) {
    res.status(400).json({ ok: false, error: "user_context_missing" });
    return;
  }

  try {
    const context = decryptHighLevelUserContext(encryptedData, sharedSecret);
    const companyId = typeof context.companyId === "string" ? context.companyId : "";
    const userId = typeof context.userId === "string" ? context.userId : "";
    const isAgency = context.type === "agency";
    const isAuthorizedAgencyUser = context.isAgencyOwner === true || context.role === "admin";

    if (!companyId || !userId || !isAgency || !isAuthorizedAgencyUser) {
      res.status(403).json({ ok: false, error: "agency_admin_required" });
      return;
    }

    const result = await getDatabasePool().query<{ agency_id: string; connection_id: string }>(
      `SELECT a.id AS agency_id, c.id AS connection_id
       FROM app.agencies a
       JOIN app.ghl_connections c ON c.agency_id = a.id
       WHERE c.company_id = $1 AND c.status = 'connected'
       ORDER BY c.updated_at DESC
       LIMIT 1`,
      [companyId],
    );

    const connection = result.rows[0];
    if (!connection) {
      res.status(409).json({ ok: false, error: "highlevel_oauth_connection_required" });
      return;
    }

    res.status(200).json({
      ok: true,
      sessionToken: createAgencySession(connection.agency_id, connection.connection_id, 15 * 60 * 1000),
      companyId,
    });
  } catch {
    res.status(401).json({ ok: false, error: "user_context_invalid" });
  }
}
