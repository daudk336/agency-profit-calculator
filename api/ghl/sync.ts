import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getAgencySession } from "../_lib/session.js";
import { syncAgency } from "../_lib/sync.js";

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ ok: false, error: "method_not_allowed" });
    return;
  }
  const session = getAgencySession(req);
  if (!session) {
    res.status(401).json({ ok: false, error: "unauthorized" });
    return;
  }
  try {
    const result = await syncAgency(session.connectionId, session.agencyId);
    res.status(200).json({ ok: true, ...result, syncedAt: new Date().toISOString() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "sync_failed";
    const status = message === "ghl_reauthorization_required" ? 409 : 502;
    res.status(status).json({ ok: false, error: message });
  }
}
