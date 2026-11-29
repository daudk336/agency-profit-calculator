import { describe, expect, it } from "vitest";
import { calculateAgency, calculateClient } from "./calc";
import type { AgencyExpenses, Client } from "./types";

const noExpenses: AgencyExpenses = {
  ghlPlan: 0, software: 0, staff: 0, advertising: 0, other: 0,
};

function client(overrides: Partial<Client> = {}): Client {
  return {
    id: "client-1",
    name: "Test client",
    monthlySubscription: 0,
    setupFee: 0,
    usageCost: 0,
    usageMarkupPercent: 0,
    ...overrides,
  };
}

describe("calculateClient", () => {
  it("returns zero values for a client with zero revenue", () => {
    expect(calculateClient(client())).toEqual({
      usageRevenue: 0,
      monthlyRevenue: 0,
      monthlyProfit: 0,
      marginPercent: 0,
    });
  });

  it("calculates usage with 0% markup", () => {
    expect(calculateClient(client({
      monthlySubscription: 100,
      usageCost: 20,
      usageMarkupPercent: 0,
    }))).toEqual({
      usageRevenue: 0,
      monthlyRevenue: 100,
      monthlyProfit: 80,
      marginPercent: 80,
    });
  });

  it("calculates usage with 100% markup using the specified formula", () => {
    expect(calculateClient(client({
      monthlySubscription: 100,
      usageCost: 20,
      usageMarkupPercent: 100,
    }))).toEqual({
      usageRevenue: 20,
      monthlyRevenue: 120,
      monthlyProfit: 100,
      marginPercent: (100 / 120) * 100,
    });
  });
});

describe("calculateAgency", () => {
  it("returns zero totals for zero clients", () => {
    expect(calculateAgency([], noExpenses)).toEqual({
      totalMonthlyRevenue: 0,
      totalClientCosts: 0,
      totalAgencyExpenses: 0,
      monthlyNetProfit: 0,
      marginPercent: 0,
      annualRevenue: 0,
      annualNetProfit: 0,
      totalSetupFees: 0,
    });
  });

  it("calculates mixed totals for three clients", () => {
    const clients = [
      client({
        id: "a", monthlySubscription: 100, setupFee: 50,
        usageCost: 20, usageMarkupPercent: 100,
      }),
      client({
        id: "b", monthlySubscription: 200, setupFee: 75,
        usageCost: 40, usageMarkupPercent: 0,
      }),
      client({
        id: "c", monthlySubscription: 50, setupFee: 25,
        usageCost: 10, usageMarkupPercent: 50,
      }),
    ];
    const expenses: AgencyExpenses = {
      ghlPlan: 30, software: 10, staff: 100, advertising: 20, other: 5,
    };

    expect(calculateAgency(clients, expenses)).toEqual({
      totalMonthlyRevenue: 375,
      totalClientCosts: 70,
      totalAgencyExpenses: 165,
      monthlyNetProfit: 140,
      marginPercent: (140 / 375) * 100,
      annualRevenue: 4500,
      annualNetProfit: 1680,
      totalSetupFees: 150,
    });
  });
});