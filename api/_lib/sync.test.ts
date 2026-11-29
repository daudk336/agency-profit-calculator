import { describe, expect, it } from "vitest";
import { extractMonthlyAmount } from "./sync.js";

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

  it("rejects non-finite and missing month values", () => {
    expect(extractMonthlyAmount({ "2026-11": "not-a-number" }, "2026-11")).toBeNull();
    expect(extractMonthlyAmount({}, "2026-11")).toBeNull();
  });
});
