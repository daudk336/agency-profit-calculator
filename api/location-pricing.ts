import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDatabasePool } from "./_lib/db.js";
import { getAgencySession } from "./_lib/session.js";

function amount(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1_000_000_000 ? parsed : null;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "PUT") {
    res.setHeader("Allow", "PUT");
    res.status(405).json({ ok: false, error: "method_not_allowed" });
    return;
  }
  const session = getAgencySession(req);
  if (!session) {
    res.status(401).json({ ok: false, error: "unauthorized" });
    return;
  }
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const locationId = typeof body.locationId === "string" ? body.locationId : "";
  const monthlySubscription = amount(body.monthlySubscription);
  const setupFee = amount(body.setupFee);
  const usageMarkupPercent = amount(body.usageMarkupPercent);
  if (!locationId || monthlySubscription === null || setupFee === null || usageMarkupPercent === null) {
    res.status(400).json({ ok: false, error: "invalid_pricing" });
    return;
  }
  try {
    const result = await getDatabasePool().query(
      `INSERT INTO app.location_pricing
        (agency_id, location_id, monthly_subscription, setup_fee, usage_markup_percent, effective_from)
       SELECT $1, l.id, $3, $4, $5, CURRENT_DATE
       FROM app.locations l WHERE l.id = $2 AND l.agency_id = $1
       ON CONFLICT (location_id)
       DO UPDATE SET monthly_subscription = EXCLUDED.monthly_subscription,
                     setup_fee = EXCLUDED.setup_fee,
                     usage_markup_percent = EXCLUDED.usage_markup_percent,
                     updated_at = now()`,
      [session.agencyId, locationId, monthlySubscription, setupFee, usageMarkupPercent],
    );
    if (result.rowCount !== 1) {
      res.status(404).json({ ok: false, error: "location_not_found" });
      return;
    }
    res.status(200).json({ ok: true });
  } catch {
    res.status(503).json({ ok: false, error: "pricing_save_failed" });
  }
}
