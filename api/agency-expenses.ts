import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDatabasePool } from "./_lib/db.js";
import { getAgencySession } from "./_lib/session.js";

const CATEGORY_MAP: Record<string, string> = { ghlPlan: "ghl_plan", software: "software", staff: "staff", advertising: "advertising", other: "other" };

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
  const requestedCategory = typeof body.category === "string" ? body.category : "";
  const category = CATEGORY_MAP[requestedCategory] ?? "";
  const amount = typeof body.amount === "number" ? body.amount : Number(body.amount);
  if (!category || !Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000) {
    res.status(400).json({ ok: false, error: "invalid_expense" });
    return;
  }
  try {
    const pool = getDatabasePool();
    const existing = await pool.query<{ id: string }>(
      `SELECT id FROM app.agency_expenses
       WHERE agency_id = $1 AND category = $2 AND effective_to IS NULL
       ORDER BY updated_at DESC LIMIT 1`,
      [session.agencyId, category],
    );
    if (existing.rows[0]) {
      await pool.query(
        "UPDATE app.agency_expenses SET amount = $2, frequency = 'monthly', updated_at = now() WHERE id = $1",
        [existing.rows[0].id, amount],
      );
    } else {
      await pool.query(
        `INSERT INTO app.agency_expenses
          (agency_id, category, name, amount, frequency, effective_from)
         VALUES ($1, $2, $3, $4, 'monthly', CURRENT_DATE)`,
        [session.agencyId, category, category, amount],
      );
    }
    res.status(200).json({ ok: true });
  } catch {
    res.status(503).json({ ok: false, error: "expense_save_failed" });
  }
}
