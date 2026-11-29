import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDatabasePool } from "./_lib/db.js";
import { getAgencySession } from "./_lib/session.js";

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ ok: false, error: "method_not_allowed" });
    return;
  }
  const session = getAgencySession(req);
  if (!session) {
    res.status(401).json({ ok: false, error: "unauthorized" });
    return;
  }

  try {
    const pool = getDatabasePool();
    const [locations, expenses, latestSync] = await Promise.all([
      pool.query(
        `SELECT l.id, l.ghl_location_id AS "ghlLocationId", l.name,
                l.timezone, l.is_active AS "isActive",
                COALESCE(p.monthly_subscription, 0)::float8 AS "monthlySubscription",
                COALESCE(p.setup_fee, 0)::float8 AS "setupFee",
                COALESCE(p.usage_markup_percent, 0)::float8 AS "usageMarkupPercent",
                COALESCE(u.usage_cost, 0)::float8 AS "usageCost"
         FROM app.locations l
         LEFT JOIN LATERAL (
           SELECT monthly_subscription, setup_fee, usage_markup_percent
           FROM app.location_pricing
           WHERE location_id = l.id
           ORDER BY effective_from DESC LIMIT 1
         ) p ON true
         LEFT JOIN LATERAL (
           SELECT SUM(total_cost) AS usage_cost
           FROM app.usage_records
           WHERE location_id = l.id
             AND usage_period_start >= date_trunc('month', CURRENT_DATE)::date
             AND usage_period_start < (date_trunc('month', CURRENT_DATE) + interval '1 month')::date
         ) u ON true
         WHERE l.agency_id = $1 AND l.is_active = true
         ORDER BY l.name ASC`,
        [session.agencyId],
      ),
      pool.query(
        `SELECT id, category, name, amount::float8 AS amount, frequency
         FROM app.agency_expenses
         WHERE agency_id = $1 AND effective_from <= CURRENT_DATE
           AND (effective_to IS NULL OR effective_to >= CURRENT_DATE)
         ORDER BY category, name`,
        [session.agencyId],
      ),
      pool.query(
        `SELECT status, started_at AS "startedAt", completed_at AS "completedAt",
                locations_synced AS "locationsSynced", usage_records_synced AS "usageRecordsSynced",
                error_code AS "errorCode", error_message AS "errorMessage"
         FROM app.sync_runs WHERE agency_id = $1
         ORDER BY started_at DESC LIMIT 1`,
        [session.agencyId],
      ),
    ]);
    res.status(200).json({
      ok: true,
      locations: locations.rows,
      expenses: expenses.rows,
      latestSync: latestSync.rows[0] ?? null,
      generatedAt: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({ ok: false, error: "dashboard_unavailable" });
  }
}
