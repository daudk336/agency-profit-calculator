export interface Client {
  id: string;
  name: string;
  monthlySubscription: number;
  setupFee: number;
  usageCost: number;
  usageMarkupPercent: number;
}
export interface AgencyExpenses {
  ghlPlan: number;
  software: number;
  staff: number;
  advertising: number;
  other: number;
}
export interface ClientCalculation {
  usageRevenue: number;
  monthlyRevenue: number;
  monthlyProfit: number;
  marginPercent: number;
}
export interface AgencyCalculation {
  totalMonthlyRevenue: number;
  totalClientCosts: number;
  totalAgencyExpenses: number;
  monthlyNetProfit: number;
  marginPercent: number;
  annualRevenue: number;
  annualNetProfit: number;
  totalSetupFees: number;
}