import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDatabasePool } from "../_lib/db.js";
import { syncAgency } from "../_lib/sync.js";

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    res.status(405).json({ ok: false, error: "method_not_allowed" });
    return;
  }
  const secret = process.env.CRON_SECRET ?? "";
  const authorization = req.headers.authorization ?? "";
  if (!secret || authorization !== `Bearer ${secret}`) {
    res.status(401).json({ ok: false, error: "unauthorized" });
    return;
  }

  const connections = await getDatabasePool().query<{ id: string; agency_id: string }>(
    "SELECT id, agency_id FROM app.ghl_connections WHERE status = 'connected' ORDER BY updated_at ASC",
  );
  const results: Array<{ connectionId: string; ok: boolean; locationsSynced?: number; usageRecordsSynced?: number; error?: string }> = [];
  for (const connection of connections.rows) {
    try {
      const result = await syncAgency(connection.id, connection.agency_id);
      results.push({ connectionId: connection.id, ok: true, locationsSynced: result.locationsSynced, usageRecordsSynced: result.usageRecordsSynced });
    } catch (error) {
      results.push({ connectionId: connection.id, ok: false, error: error instanceof Error ? error.message : "sync_failed" });
    }
  }
  res.status(200).json({ ok: true, processed: results.length, results });
}
