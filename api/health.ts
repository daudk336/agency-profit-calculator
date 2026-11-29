import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDatabasePool } from "./_lib/db.js";

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ ok: false, error: "Method not allowed" });
    return;
  }

  if (!process.env.DATABASE_URL) {
    res.status(503).json({ ok: false, database: "not_configured" });
    return;
  }

  try {
    await getDatabasePool().query("SELECT 1");
    res.status(200).json({ ok: true, database: "connected" });
  } catch {
    // Never return connection details or provider error text to the browser.
    console.error("[api/health] Database connectivity check failed");
    res.status(503).json({ ok: false, database: "unavailable" });
  }
}
