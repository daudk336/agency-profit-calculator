import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDatabasePool } from "../_lib/db.js";
import { getAgencySession } from "../_lib/session.js";

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ ok: false, error: "Method not allowed" });
    return;
  }

  const session = getAgencySession(req);
  if (!session) {
    res.status(200).json({ connected: false });
    return;
  }

  try {
    const result = await getDatabasePool().query<{
      status: string;
      company_id: string | null;
    }>(
      `SELECT status, company_id
       FROM app.ghl_connections
       WHERE id = $1 AND agency_id = $2
       LIMIT 1`,
      [session.connectionId, session.agencyId],
    );

    const connection = result.rows[0];
    res.status(200).json({
      connected: Boolean(connection && connection.status === "connected"),
      companyId: connection?.company_id ?? null,
    });
  } catch {
    res.status(503).json({ connected: false, error: "status_unavailable" });
  }
}
