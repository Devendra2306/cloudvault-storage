import { PLANS, STORAGE_ADDONS } from "../lib/plans.js";

export default function BillingPage({ account, onBack }) {
  return (
    <div style={{ maxWidth: 900 }}>
      <button type="button" onClick={onBack} className="page-back-btn">← Back</button>
      <h1 style={title}>Billing & plans</h1>
      {account?.onTrial && (
        <p style={{ color: "var(--accent-amber)", marginBottom: 20, fontSize: 14 }}>
          Pro trial active — {account.trialDaysLeft} days remaining, then your plan moves to Free.
        </p>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14, marginBottom: 32 }}>
        {PLANS.map((p) => (
          <div
            key={p.id}
            className={`plan-card${p.highlight ? " highlight" : ""}`}
            style={{
              borderColor: account?.plan === p.id ? "var(--accent)" : undefined,
            }}
          >
            <h3 style={{ margin: 0 }}>{p.name}</h3>
            <div style={{ fontSize: 28, fontWeight: 800, margin: "8px 0" }}>
              {p.price}
              <span style={{ fontSize: 13, fontWeight: 500, color: "var(--text-muted)" }}>{p.period}</span>
            </div>
            <p style={{ color: "var(--text-muted)", fontSize: 13 }}>{p.storage}</p>
            <ul style={{ fontSize: 12, color: "var(--text-secondary)", paddingLeft: 18, margin: "12px 0" }}>
              {p.features.map((f) => (
                <li key={f} style={{ marginBottom: 4 }}>{f}</li>
              ))}
            </ul>
            <p style={{ color: "var(--text-secondary)" }}>
              {p.id === "free" ? (account?.plan === "free" ? "Current plan" : "Available") : "Coming soon"}
            </p>
          </div>
        ))}
      </div>

      <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Add storage</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {STORAGE_ADDONS.map((a) => (
          <span key={a.id} className="btn-secondary">
            {a.label} · {a.price}
          </span>
        ))}
      </div>
    </div>
  );
}

const title = { fontSize: 26, fontWeight: 800, marginBottom: 8 };
