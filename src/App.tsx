import { useEffect, useState } from "react";
import { calculateAgency, calculateClient } from "./calc";
import type { AgencyExpenses, Client } from "./types";
import "./App.css";

const emptyExpenses: AgencyExpenses = {
  ghlPlan: 0, software: 0, staff: 0, advertising: 0, other: 0,
};

const expenseFields: { key: keyof AgencyExpenses; label: string }[] = [
  { key: "ghlPlan", label: "HighLevel plan" },
  { key: "software", label: "Other software" },
  { key: "staff", label: "Staff & contractors" },
  { key: "advertising", label: "Advertising" },
  { key: "other", label: "Other expenses" },
];

function newClient(): Client {
  return {
    id: crypto.randomUUID(), name: "",
    monthlySubscription: 0, setupFee: 0, usageCost: 0, usageMarkupPercent: 0,
  };
}

function readNonNegativeNumber(value: string): number {
  if (value.trim() === "") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

const money = (value: number) => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 2,
}).format(value);
const percent = (value: number) => `${value.toFixed(2)}%`;

export default function App() {
  const [clients, setClients] = useState<Client[]>([]);
  const [expenses, setExpenses] = useState<AgencyExpenses>(emptyExpenses);
  const totals = calculateAgency(clients, expenses);
  const [ghlConnected, setGhlConnected] = useState<boolean | null>(null);
  const [sessionToken, setSessionToken] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function checkStatus(sessionToken?: string) {
      const response = await fetch("/api/ghl/status", {
        headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Unable to check HighLevel connection");
      const data = await response.json() as { connected?: boolean };
      if (active) {
        setGhlConnected(Boolean(data.connected));
        setSessionToken(sessionToken ?? "");
      }
      if (data.connected) {
        try {
          if (active) setSyncing(true);
          await fetch("/api/ghl/sync", {
            method: "POST",
            headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
            cache: "no-store",
          }).then(async (syncResponse) => {
            if (!syncResponse.ok) {
              const errorData = await syncResponse.json().catch(() => ({})) as { error?: string };
              throw new Error(errorData.error ?? "Automatic sync failed");
            }
          });
          const dashboardResponse = await fetch("/api/dashboard", {
            headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
            cache: "no-store",
          });
          if (!dashboardResponse.ok) throw new Error("Could not load synced agency data");
          const dashboard = await dashboardResponse.json() as {
            locations?: Array<{ id: string; name: string; monthlySubscription: number; setupFee: number; usageMarkupPercent: number; usageCost: number }>;
            expenses?: Array<{ category: string; amount: number; frequency: string }>;
            latestSync?: { completedAt?: string | null } | null;
          };
          if (active) {
            setClients((dashboard.locations ?? []).map((location) => ({
              id: location.id,
              name: location.name,
              monthlySubscription: Number(location.monthlySubscription) || 0,
              setupFee: Number(location.setupFee) || 0,
              usageCost: Number(location.usageCost) || 0,
              usageMarkupPercent: Number(location.usageMarkupPercent) || 0,
            })));
            const nextExpenses = { ...emptyExpenses };
            for (const expense of dashboard.expenses ?? []) {
              const key = (expense.category === "ghl_plan" ? "ghlPlan" : expense.category) as keyof AgencyExpenses;
              if (key in nextExpenses) {
                const amount = Number(expense.amount) || 0;
                nextExpenses[key] += expense.frequency === "annual" ? amount / 12 : amount;
              }
            }
            setExpenses(nextExpenses);
            setLastSyncedAt(dashboard.latestSync?.completedAt ?? new Date().toISOString());
            setSyncError(null);
          }
        } catch (error) {
          if (active) setSyncError(error instanceof Error ? error.message : "Automatic sync failed");
        } finally {
          if (active) setSyncing(false);
        }
      }
    }

    if (window.parent === window) {
      checkStatus().catch(() => active && setGhlConnected(false));
      return () => { active = false; };
    }

    let settled = false;
    const timeout = window.setTimeout(() => {
      if (!settled && active) setGhlConnected(false);
      window.removeEventListener("message", handleMessage);
    }, 8000);

    async function handleMessage(event: MessageEvent) {
      if (event.source !== window.parent || event.data?.message !== "REQUEST_USER_DATA_RESPONSE") return;
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      window.removeEventListener("message", handleMessage);

      try {
        const response = await fetch("/api/ghl/context", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ encryptedData: event.data.payload }),
          cache: "no-store",
        });
        if (!response.ok) throw new Error("HighLevel identity could not be verified");
        const result = await response.json() as { sessionToken: string };
        await checkStatus(result.sessionToken);
      } catch {
        if (active) setGhlConnected(false);
      }
    }

    window.addEventListener("message", handleMessage);
    window.parent.postMessage({ message: "REQUEST_USER_DATA" }, "*");

    return () => {
      active = false;
      window.clearTimeout(timeout);
      window.removeEventListener("message", handleMessage);
    };
  }, []);


  // Refresh the 15-minute bearer session before it expires. HighLevel documents
  // REQUEST_USER_DATA as a repeatable parent-window request for Custom Pages.
  useEffect(() => {
    if (!sessionToken || window.parent === window) return;

    let active = true;
    let pending = false;
    let timeoutId = 0;

    async function refreshEmbeddedSession() {
      if (pending || !active) return;
      pending = true;

      try {
        const encryptedData = await new Promise<string>((resolve, reject) => {
          const timeout = window.setTimeout(() => {
            window.removeEventListener("message", handleMessage);
            reject(new Error("Timed out refreshing HighLevel session"));
          }, 8000);
          timeoutId = timeout;

          function handleMessage(event: MessageEvent) {
            if (event.source !== window.parent || event.data?.message !== "REQUEST_USER_DATA_RESPONSE") return;
            window.clearTimeout(timeout);
            window.removeEventListener("message", handleMessage);
            if (typeof event.data.payload !== "string" || !event.data.payload) {
              reject(new Error("HighLevel returned an invalid session payload"));
              return;
            }
            resolve(event.data.payload);
          }

          window.addEventListener("message", handleMessage);
          window.parent.postMessage({ message: "REQUEST_USER_DATA" }, "*");
        });

        const response = await fetch("/api/ghl/context", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ encryptedData }),
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Could not refresh HighLevel session");
        const result = await response.json() as { sessionToken?: string };
        if (!result.sessionToken) throw new Error("HighLevel session refresh returned no token");
        if (active) {
          setSessionToken(result.sessionToken);
          setSyncError(null);
        }
      } catch (error) {
        if (active) setSyncError(error instanceof Error ? error.message : "Could not refresh HighLevel session");
      } finally {
        pending = false;
      }
    }

    const interval = window.setInterval(() => {
      void refreshEmbeddedSession();
    }, 10 * 60 * 1000);

    return () => {
      active = false;
      window.clearInterval(interval);
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, [sessionToken]);

  function updateClient<K extends keyof Client>(id: string, key: K, value: Client[K]) {
    setClients((current) =>
      current.map((client) => client.id === id ? { ...client, [key]: value } : client),
    );
  }

  function updateExpense(key: keyof AgencyExpenses, value: number) {
    setExpenses((current) => ({ ...current, [key]: value }));
  }

  async function savePricing(clientId: string) {
    const client = clients.find((item) => item.id === clientId);
    if (!client || !ghlConnected) return;
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
      const response = await fetch("/api/location-pricing", {
        method: "PUT", headers,
        body: JSON.stringify({
          locationId: client.id,
          monthlySubscription: client.monthlySubscription,
          setupFee: client.setupFee,
          usageMarkupPercent: client.usageMarkupPercent,
        }),
      });
      if (!response.ok) throw new Error("Could not save client pricing");
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "Could not save client pricing");
    }
  }

  async function saveExpense(category: keyof AgencyExpenses) {
    if (!ghlConnected) return;
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
      const response = await fetch("/api/agency-expenses", {
        method: "PUT", headers,
        body: JSON.stringify({ category, amount: expenses[category] }),
      });
      if (!response.ok) throw new Error("Could not save agency expense");
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "Could not save agency expense");
    }
  }

  async function runSync() {
    setSyncing(true);
    setSyncError(null);
    try {
      const headers: Record<string, string> = sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {};
      const syncResponse = await fetch("/api/ghl/sync", { method: "POST", headers, cache: "no-store" });
      if (!syncResponse.ok) {
        const body = await syncResponse.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? "Automatic sync failed");
      }
      const response = await fetch("/api/dashboard", { headers, cache: "no-store" });
      if (!response.ok) throw new Error("Could not load synced agency data");
      const data = await response.json() as {
        locations?: Array<{ id: string; name: string; monthlySubscription: number; setupFee: number; usageMarkupPercent: number; usageCost: number }>;
        latestSync?: { completedAt?: string | null } | null;
      };
      setClients((data.locations ?? []).map((location) => ({
        id: location.id, name: location.name,
        monthlySubscription: Number(location.monthlySubscription) || 0,
        setupFee: Number(location.setupFee) || 0,
        usageCost: Number(location.usageCost) || 0,
        usageMarkupPercent: Number(location.usageMarkupPercent) || 0,
      })));
      setLastSyncedAt(data.latestSync?.completedAt ?? new Date().toISOString());
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "Automatic sync failed");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Agency Utility Hub · Finance</p>
          <h1>Agency profitability</h1>
          <p className="subtitle">See what your clients earn you, what they cost, and what stays in the business.</p>
        </div>
        <div className="top-actions">
          <div className="top-badge">
            <span className={`status-dot ${ghlConnected ? "connected" : "disconnected"}`} />
            {ghlConnected === null ? "Checking connection" : ghlConnected ? "HighLevel connected" : "Manual mode"}
          </div>
          {ghlConnected && <button className="button-secondary" type="button" onClick={runSync} disabled={syncing}>
            {syncing ? "Syncing…" : "Sync now"}
          </button>}
          <a className="button-primary connect-button" href="/api/ghl/connect" target={window.parent === window ? undefined : "_top"}>
            {ghlConnected ? "Reconnect HighLevel" : "Connect HighLevel"}
          </a>
        </div>
      </header>

      <section className="summary-grid" aria-label="Agency overview">
        <article className="summary-card">
          <p className="summary-label">Monthly revenue</p>
          <p className="summary-value">{money(totals.totalMonthlyRevenue)}</p>
          <p className="summary-foot">Recurring client revenue</p>
        </article>
        <article className="summary-card">
          <p className="summary-label">Monthly net profit</p>
          <p className={`summary-value ${totals.monthlyNetProfit >= 0 ? "positive" : ""}`}>{money(totals.monthlyNetProfit)}</p>
          <p className="summary-foot">After client costs and agency expenses</p>
        </article>
        <article className="summary-card">
          <p className="summary-label">Profit margin</p>
          <p className="summary-value">{percent(totals.marginPercent)}</p>
          <p className="summary-foot">Net profit as a share of revenue</p>
        </article>
        <article className="summary-card">
          <p className="summary-label">Annual net profit</p>
          <p className="summary-value">{money(totals.annualNetProfit)}</p>
          <p className="summary-foot">Current month × 12</p>
        </article>
      </section>

      <div className="content-grid">
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Client breakdown</h2>
              <p className="panel-description">Add each client and enter their monthly subscription and usage details.</p>
            </div>
            <button className="button-primary" type="button" onClick={() => setClients((current) => [...current, newClient()])}>
              + Add client
            </button>
          </div>

          {clients.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">＋</div>
              <h3>Start with your first client</h3>
              <p>Enter subscription revenue, usage costs and your markup to calculate client profitability.</p>
              <button className="button-primary" type="button" onClick={() => setClients([newClient()])}>Add your first client</button>
            </div>
          ) : (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Client</th><th>Subscription</th><th>Setup fee</th><th>Usage cost</th>
                      <th>Markup %</th><th>Usage revenue</th><th>Total revenue</th>
                      <th>Client profit</th><th>Margin</th><th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {clients.map((client) => {
                      const result = calculateClient(client);
                      return (
                        <tr key={client.id}>
                          <td><input className="client-name" aria-label="Client name" placeholder="Client name" value={client.name}
                            onChange={(event) => updateClient(client.id, "name", event.target.value)} /></td>
                          <td><input aria-label="Monthly subscription" type="number" min="0" step="any" value={client.monthlySubscription}
                            onBlur={() => savePricing(client.id)}
                            onChange={(event) => updateClient(client.id, "monthlySubscription", readNonNegativeNumber(event.target.value))} /></td>
                          <td><input aria-label="Setup fee" type="number" min="0" step="any" value={client.setupFee}
                            onBlur={() => savePricing(client.id)}
                            onChange={(event) => updateClient(client.id, "setupFee", readNonNegativeNumber(event.target.value))} /></td>
                          <td><input aria-label="Usage cost" type="number" min="0" step="any" value={client.usageCost}
                            onChange={(event) => updateClient(client.id, "usageCost", readNonNegativeNumber(event.target.value))} /></td>
                          <td><input aria-label="Usage markup percentage" type="number" min="0" step="any" value={client.usageMarkupPercent}
                            onBlur={() => savePricing(client.id)}
                            onChange={(event) => updateClient(client.id, "usageMarkupPercent", readNonNegativeNumber(event.target.value))} /></td>
                          <td className="calculated">{money(result.usageRevenue)}</td>
                          <td className="calculated">{money(result.monthlyRevenue)}</td>
                          <td className="profit">{money(result.monthlyProfit)}</td>
                          <td className="calculated">{percent(result.marginPercent)}</td>
                          <td><button className="remove-button" type="button" aria-label={`Remove ${client.name || "client"}`}
                            onClick={() => setClients((current) => current.filter((item) => item.id !== client.id))}>Remove</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="table-footer">
                <p className="helper-text">{clients.length} {clients.length === 1 ? "client" : "clients"} included · All figures update automatically</p>
                <button className="button-secondary" type="button" onClick={() => setClients((current) => [...current, newClient()])}>+ Add another client</button>
              </div>
            </>
          )}
        </section>

        <aside>
          <section className="panel">
            <div className="panel-header">
              <div><h2 className="panel-title">Agency expenses</h2><p className="panel-description">Your monthly operating costs.</p></div>
            </div>
            <div className="panel-body">
              <div className="expense-list">
                {expenseFields.map((field) => (
                  <label className="expense-row" key={field.key}>
                    <span>{field.label}</span>
                    <input className="expense-input" aria-label={field.label} type="number" min="0" step="any"
                      value={expenses[field.key]} onBlur={() => saveExpense(field.key)} onChange={(event) => updateExpense(field.key, readNonNegativeNumber(event.target.value))} />
                  </label>
                ))}
              </div>
              <div className="expense-total"><span>Total expenses</span><strong>{money(totals.totalAgencyExpenses)}</strong></div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div><h2 className="panel-title">Profit summary</h2><p className="panel-description">How the monthly numbers add up.</p></div>
            </div>
            <div className="panel-body">
              <div className="result-list">
                <div className="result-row"><span>Client revenue</span><strong>{money(totals.totalMonthlyRevenue)}</strong></div>
                <div className="result-row"><span>Client usage costs</span><strong>− {money(totals.totalClientCosts)}</strong></div>
                <div className="result-row"><span>Agency expenses</span><strong>− {money(totals.totalAgencyExpenses)}</strong></div>
                <div className="result-row highlight"><span>Monthly net profit</span><strong>{money(totals.monthlyNetProfit)}</strong></div>
                <div className="result-row"><span>Annual revenue</span><strong>{money(totals.annualRevenue)}</strong></div>
                <div className="result-row"><span>Annual net profit</span><strong>{money(totals.annualNetProfit)}</strong></div>
                <div className="result-row"><span>One-time setup fees</span><strong>{money(totals.totalSetupFees)}</strong></div>
              </div>
              <p className="result-note">Usage markup is your agency's setting. A 75% markup means a $300 cost is billed as $525, before the subscription is added.</p>
            </div>
          </section>
        </aside>
      </div>
      <p className="footer-note">
        {ghlConnected ? (lastSyncedAt ? `HighLevel data last synced ${new Date(lastSyncedAt).toLocaleString()}.` : "HighLevel data is connected.") : "Connect HighLevel to import your agency locations and usage costs."}
        {syncError ? ` Sync issue: ${syncError}` : ""}
      </p>
    </main>
  );
}
