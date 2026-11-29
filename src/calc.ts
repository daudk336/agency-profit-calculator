import type { AgencyCalculation, AgencyExpenses, Client, ClientCalculation } from "./types";

function validInput(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}
function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}
function sum(values: number[]): number {
  return finite(values.reduce((total, value) => total + validInput(value), 0));
}

export function calculateClient(client: Client): ClientCalculation {
  const subscription = validInput(client.monthlySubscription);
  const usageCost = validInput(client.usageCost);
  const markupPercent = validInput(client.usageMarkupPercent);
  const usageRevenue = finite(usageCost * (1 + markupPercent / 100));
  const monthlyRevenue = finite(subscription + usageRevenue);
  const monthlyProfit = finite(monthlyRevenue - usageCost);
  const marginPercent = monthlyRevenue > 0
    ? finite((monthlyProfit / monthlyRevenue) * 100)
    : 0;
  return { usageRevenue, monthlyRevenue, monthlyProfit, marginPercent };
}

export function calculateAgency(clients: Client[], expenses: AgencyExpenses): AgencyCalculation {
  const calculations = clients.map(calculateClient);
  const totalMonthlyRevenue = sum(calculations.map((client) => client.monthlyRevenue));
  const totalClientCosts = sum(clients.map((client) => client.usageCost));
  const totalAgencyExpenses = sum([
    expenses.ghlPlan, expenses.software, expenses.staff,
    expenses.advertising, expenses.other,
  ]);
  const monthlyNetProfit = finite(totalMonthlyRevenue - totalClientCosts - totalAgencyExpenses);
  const marginPercent = totalMonthlyRevenue > 0
    ? finite((monthlyNetProfit / totalMonthlyRevenue) * 100)
    : 0;
  return {
    totalMonthlyRevenue, totalClientCosts, totalAgencyExpenses,
    monthlyNetProfit, marginPercent,
    annualRevenue: finite(totalMonthlyRevenue * 12),
    annualNetProfit: finite(monthlyNetProfit * 12),
    totalSetupFees: sum(clients.map((client) => client.setupFee)),
  };
}