import { describe, expect, it } from "vitest";
import { extractMonthlyAmount, getWalletUsageParseStats, isValidUsageMonth } from "./sync.js";

describe("extractMonthlyAmount", () => {
  it("reads a month stored as a direct property", () => {
    expect(extractMonthlyAmount({ "2026-11": 42.5 }, "2026-11")).toBe(42.5);
  });

  it("reads month values from a nested object", () => {
    expect(extractMonthlyAmount({ months: { "2026-11": "18.25" } }, "2026-11")).toBe(18.25);
  });

  it("reads month values from usage record arrays", () => {
    expect(extractMonthlyAmount({
      usageRecords: [{ month: "2026-11", totalCost: 9.75 }],
    }, "2026-11")).toBe(9.75);
  });

  it("does not mistake an all-time total for a monthly value", () => {
    expect(extractMonthlyAmount({ total: 150 }, "2026-11")).toBeNull();
  });

  it("accepts the YYYY-MM month identifiers returned by the wallet API", () => {
    expect(isValidUsageMonth("2026-11")).toBe(true);
    expect(isValidUsageMonth("2026-1")).toBe(false);
    expect(isValidUsageMonth("not-a-month")).toBe(false);
  });

  it("rejects non-finite and missing month values", () => {
    expect(extractMonthlyAmount({ "2026-11": "not-a-number" }, "2026-11")).toBeNull();
    expect(extractMonthlyAmount({}, "2026-11")).toBeNull();
  });
});

describe("getWalletUsageParseStats", () => {
  it("flags rows whose undocumented shape cannot be parsed instead of treating them as zero usage", () => {
    expect(getWalletUsageParseStats([
      { location: "location-1", total: 150 },
      { location: "location-2", monthlySpend: { "2026-11": 20 } },
    ], ["2026-11"])).toEqual({
      recognizedRows: 0,
      unrecognizedRows: 2,
    });
  });

  it("counts rows with a recognized location id and at least one monthly amount", () => {
    expect(getWalletUsageParseStats([
      { locationId: "location-1", "2026-11": 20 },
      { id: "location-2", months: { "2026-11": 0 } },
      { locationId: "location-3", total: 150 },
    ], ["2026-11"])).toEqual({
      recognizedRows: 2,
      unrecognizedRows: 1,
    });
  });

  it("treats an empty usage response as a valid empty result", () => {
    expect(getWalletUsageParseStats([], ["2026-11"])).toEqual({
      recognizedRows: 0,
      unrecognizedRows: 0,
    });
  });
});
