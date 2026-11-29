import { useState } from "react";
import { calculateAgency, calculateClient } from "./calc";
import type { AgencyExpenses, Client } from "./types";

const emptyExpenses: AgencyExpenses = {
  ghlPlan: 0,
  software: 0,
  staff: 0,
  advertising: 0,
  other: 0,
};

const clientFields: { key: keyof Omit<Client, "id">; label: string; numeric: boolean }[] = [
  { key: "name", label: "Client name", numeric: false },
  { key: "monthlySubscription", label: "Monthly subscription", numeric: true },
  { key: "setupFee", label: "Setup fee", numeric: true },
  { key: "usageCost", label: "Usage cost", numeric: true },
  { key: "usageMarkupPercent", label: "Usage markup %", numeric: true },
];

const expenseFields: { key: keyof AgencyExpenses; label: string }[] = [
  { key: "ghlPlan", label: "GHL plan" },
  { key: "software", label: "Software" },
  { key: "staff", label: "Staff" },
  { key: "advertising", label: "Advertising" },
  { key: "other", label: "Other" },
];

function newClient(): Client {
  return {
    id: crypto.randomUUID(),
    name: "",
    monthlySubscription: 0,
    setupFee: 0,
    usageCost: 0,
    usageMarkupPercent: 0,
  };
}

function readNonNegativeNumber(value: string): number {
  if (value.trim() === "") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export default function App() {
  const [clients, setClients] = useState<Client[]>([]);
  const [expenses, setExpenses] = useState<AgencyExpenses>(emptyExpenses);
  const totals = calculateAgency(clients, expenses);

  function updateClient<K extends keyof Client>(id: string, key: K, value: Client[K]) {
    setClients((current) =>
      current.map((client) => client.id === id ? { ...client, [key]: value } : client),
    );
  }

  function updateExpense(key: keyof AgencyExpenses, value: number) {
    setExpenses((current) => ({ ...current, [key]: value }));
  }

  return (
    <main>
      <h1>Agency Profitability Calculator</h1>

      <section>
        <h2>Clients</h2>
        <table>
          <thead>
            <tr>
              {clientFields.map((field) => <th key={field.key}>{field.label}</th>)}
              <th>Usage revenue</th>
              <th>Monthly revenue</th>
              <th>Monthly profit</th>
              <th>Margin %</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((client) => {
              const result = calculateClient(client);
              return (
                <tr key={client.id}>
                  {clientFields.map((field) => (
                    <td key={field.key}>
                      {field.numeric ? (
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={client[field.key] as number}
                          onChange={(event) => updateClient(
                            client.id,
                            field.key,
                            readNonNegativeNumber(event.target.value) as Client[typeof field.key],
                          )}
                        />
                      ) : (
                        <input
                          type="text"
                          value={client.name}
                          onChange={(event) => updateClient(client.id, "name", event.target.value)}
                        />
                      )}
                    </td>
                  ))}
                  <td>{result.usageRevenue}</td>
                  <td>{result.monthlyRevenue}</td>
                  <td>{result.monthlyProfit}</td>
                  <td>{result.marginPercent}</td>
                  <td>
                    <button type="button" onClick={() =>
                      setClients((current) => current.filter((item) => item.id !== client.id))
                    }>Remove</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <button type="button" onClick={() => setClients((current) => [...current, newClient()])}>
          Add client
        </button>
      </section>

      <section>
        <h2>Agency expenses (monthly)</h2>
        {expenseFields.map((field) => (
          <div key={field.key}>
            <label>
              {field.label}{" "}
              <input
                type="number"
                min="0"
                step="any"
                value={expenses[field.key]}
                onChange={(event) => updateExpense(
                  field.key,
                  readNonNegativeNumber(event.target.value),
                )}
              />
            </label>
          </div>
        ))}
      </section>

      <section>
        <h2>Results</h2>
        <p>Total monthly revenue: {totals.totalMonthlyRevenue}</p>
        <p>Total client costs: {totals.totalClientCosts}</p>
        <p>Total agency expenses: {totals.totalAgencyExpenses}</p>
        <p>Monthly net profit: {totals.monthlyNetProfit}</p>
        <p>Margin %: {totals.marginPercent}</p>
        <p>Annual revenue: {totals.annualRevenue}</p>
        <p>Annual net profit: {totals.annualNetProfit}</p>
        <p>Total setup fees: {totals.totalSetupFees}</p>
      </section>
    </main>
  );
}