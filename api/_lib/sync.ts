import { randomUUID } from "node:crypto";
import { getDatabasePool } from "./db.js";
import { getConnection, getFreshAccessToken, ghlGet } from "./ghl-api.js";

interface GhlLocation {
  id?: string;
  name?: string;
  timezone?: string;
  [key: string]: unknown;
}
interface LocationSearchResponse {
  locations?: GhlLocation[];
}
interface WalletByLocationResponse {
  locations?: Array<Record<string, unknown>>;
  months?: string[];
  [key: string]: unknown;
}

function numeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export function isValidUsageMonth(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{4}-[0-9]{2}$/.test(value);
}

export function extractMonthlyAmount(row: Record<string, unknown>, month: string): number | null {
  const direct = numeric(row[month]);
  if (direct !== null) return direct;
  const monthly = row.months;
  if (monthly && typeof monthly === "object" && !Array.isArray(monthly)) {
    const nested = numeric((monthly as Record<string, unknown>)[month]);
    if (nested !== null) return nested;
  }
  const usage = row.usageRecords;
  if (Array.isArray(usage)) {
    const found = usage.find((entry) => entry && typeof entry === "object" &&
      ((entry as Record<string, unknown>).month === month ||
       (entry as Record<string, unknown>).period === month));
    if (found && typeof found === "object") {
      const record = found as Record<string, unknown>;
      return numeric(record.total ?? record.amount ?? record.totalCost ?? record.usage);
    }
  }
  return null;
}

function rowLocationId(row: Record<string, unknown>): string {
  const value = row.locationId ?? row.id ?? row.subAccountId;
  return typeof value === "string" ? value : "";
}

function rowLocationName(row: Record<string, unknown>): string {
  const value = row.locationName ?? row.name ?? row.businessName;
  return typeof value === "string" ? value : "Unnamed location";
}

export interface SyncResult {
  locationsSynced: number;
  usageRecordsSynced: number;
  syncRunId: string;
}

export async function syncAgency(connectionId: string, agencyId: string): Promise<SyncResult> {
  const connection = await getConnection(connectionId, agencyId);
  const pool = getDatabasePool();
  const runId = randomUUID();
  await pool.query(
    `INSERT INTO app.sync_runs (id, agency_id, connection_id, status, started_at, metadata)
     VALUES ($1, $2, $3, 'running', now(), '{}'::jsonb)`,
    [runId, agencyId, connectionId],
  );

  try {
    const token = await getFreshAccessToken(connectionId, agencyId);
    const locations: GhlLocation[] = [];
    for (let skip = 0; skip < 10_000; skip += 100) {
      const page = await ghlGet<LocationSearchResponse>("/locations/search", token, {
        companyId: connection.companyId, skip: String(skip), limit: "100", order: "asc",
      });
      const items = Array.isArray(page.locations) ? page.locations : [];
      locations.push(...items);
      if (items.length < 100) break;
    }

    for (const location of locations) {
      if (!location.id) continue;
      await pool.query(
        `INSERT INTO app.locations
          (agency_id, connection_id, ghl_location_id, name, timezone, is_active, last_synced_at, source_data)
         VALUES ($1, $2, $3, $4, $5, true, now(), $6::jsonb)
         ON CONFLICT (connection_id, ghl_location_id)
         DO UPDATE SET name = EXCLUDED.name, timezone = EXCLUDED.timezone,
                       is_active = true, last_synced_at = now(),
                       source_data = EXCLUDED.source_data, updated_at = now()`,
        [agencyId, connectionId, location.id, location.name ?? "Unnamed location",
         location.timezone ?? null, JSON.stringify(location)],
      );
    }

    const usageLocations: Array<Record<string, unknown>> = [];
    let months: string[] = [];
    for (let skip = 0; skip < 10_000; skip += 100) {
      const usagePage = await ghlGet<WalletByLocationResponse>("/wallet/usage-records/by-location", token, {
        skip: String(skip), limit: "100", sortBy: "total", sortOrder: "desc",
      });
      const pageLocations = Array.isArray(usagePage.locations) ? usagePage.locations : [];
      usageLocations.push(...pageLocations);
      if (months.length === 0 && Array.isArray(usagePage.months)) {
        months = usagePage.months.filter(isValidUsageMonth);
      }
      if (pageLocations.length < 100) break;
    }

    let usageRecordsSynced = 0;
    for (const row of usageLocations) {
      const ghlLocationId = rowLocationId(row);
      if (!ghlLocationId) continue;
      const local = await pool.query<{ id: string }>(
        "SELECT id FROM app.locations WHERE connection_id = $1 AND ghl_location_id = $2 LIMIT 1",
        [connectionId, ghlLocationId],
      );
      const localLocationId = local.rows[0]?.id ?? null;

      for (const month of months) {
        const amount = extractMonthlyAmount(row, month);
        if (amount === null) continue;
        const recordId = `wallet-month:${ghlLocationId}:${month}`;
        await pool.query(
          `INSERT INTO app.usage_records
            (agency_id, location_id, connection_id, ghl_record_id, product_key, product_name,
             quantity, unit_cost, total_cost, currency_code, usage_period_start, usage_period_end,
             occurred_at, source_data, synced_at)
           VALUES ($1, $2, $3, $4, 'highlevel_wallet_usage', 'HighLevel platform usage',
                   1, $5, $5, 'USD', $6::date, ($6::date + interval '1 month' - interval '1 day')::date,
                   NULL, $7::jsonb, now())
           ON CONFLICT (connection_id, ghl_record_id)
           DO UPDATE SET location_id = EXCLUDED.location_id, unit_cost = EXCLUDED.unit_cost,
                         total_cost = EXCLUDED.total_cost, source_data = EXCLUDED.source_data,
                         synced_at = now()`,
          [agencyId, localLocationId, connectionId, recordId, amount,
           `${month}-01`, JSON.stringify(row)],
        );
        usageRecordsSynced += 1;
      }
    }

    await pool.query(
      `UPDATE app.sync_runs
       SET status = 'succeeded', completed_at = now(), locations_synced = $2,
           usage_records_synced = $3, metadata = $4::jsonb
       WHERE id = $1`,
      [runId, locations.length, usageRecordsSynced,
       JSON.stringify({ usageLocations: usageLocations.length, months })],
    );
    await pool.query(
      "UPDATE app.ghl_connections SET last_error = NULL, updated_at = now() WHERE id = $1",
      [connectionId],
    );
    return { locationsSynced: locations.length, usageRecordsSynced, syncRunId: runId };
  } catch (error) {
    const message = error instanceof Error ? error.message : "sync_failed";
    await pool.query(
      `UPDATE app.sync_runs SET status = 'failed', completed_at = now(),
         error_code = $2, error_message = $3 WHERE id = $1`,
      [runId, message.slice(0, 80), message.slice(0, 500)],
    );
    await pool.query(
      "UPDATE app.ghl_connections SET last_error = $2, updated_at = now() WHERE id = $1",
      [connectionId, message.slice(0, 500)],
    );
    throw error;
  }
}
