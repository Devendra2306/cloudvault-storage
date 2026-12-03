import { useEffect, useState } from "react";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import { timeAgo } from "../lib/fileTypes.js";

export default function SecurityPage({ api, onBack, notify }) {
  const [sessions, setSessions] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  useEffect(() => {
    setLoading(true);
    Promise.allSettled([
      api("/account/sessions").then((d) => setSessions(d?.sessions || [])),
      api("/account/security/login-history").then((d) => setHistory(d?.history || [])),
    ]).finally(() => setLoading(false));
  }, [api]);

  const revokeAll = async () => {
    setConfirmSignOut(false);
    try {
      await api("/account/sessions", { method: "DELETE" });
      setSessions([]);
      notify("All other sessions signed out", "success");
    } catch (e) {
      notify(e.message, "error");
    }
  };

  const getDeviceIcon = (info = "") => {
    const lower = info.toLowerCase();
    if (lower.includes("mobile") || lower.includes("android") || lower.includes("iphone")) return "📱";
    if (lower.includes("mac") || lower.includes("windows") || lower.includes("linux")) return "💻";
    return "🌐";
  };

  return (
    <div style={{ maxWidth: 640 }}>
      <button type="button" onClick={onBack} style={backBtn}>← Back</button>
      <h1 style={title}>Security</h1>
      {confirmSignOut && (
        <ConfirmDialog
          title="Sign out other devices?"
          message="Other sessions will need to sign in again."
          confirmLabel="Sign out"
          onConfirm={revokeAll}
          onCancel={() => setConfirmSignOut(false)}
        />
      )}

      <section style={{ ...card, marginTop: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h3 style={sectionTitle}>Active sessions</h3>
          <button type="button" onClick={() => setConfirmSignOut(true)} style={linkBtn}>Sign out everywhere</button>
        </div>
        {loading ? (
          <p style={hint}>Loading sessions...</p>
        ) : sessions.length === 0 ? (
          <p style={hint}>No active sessions besides this one.</p>
        ) : (
          sessions.map((s) => (
            <div key={s.id} style={{ ...row, display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: 22 }}>{getDeviceIcon(s.deviceInfo)}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {s.deviceInfo?.slice(0, 60) || "Unknown device"}
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{s.ipAddress || "Unknown IP"} · {timeAgo(s.createdAt)}</div>
              </div>
            </div>
          ))
        )}
      </section>

      <section style={{ ...card, marginTop: 16 }}>
        <h3 style={sectionTitle}>Login history</h3>
        {history.slice(0, 10).map((h) => (
          <div key={h.id} style={row}>
            <div style={{ fontSize: 13 }}>{h.action}</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{h.ipAddress || "—"} · {timeAgo(h.createdAt)}</div>
          </div>
        ))}
      </section>
    </div>
  );
}

const backBtn = { background: "none", border: "none", color: "var(--accent-blue)", cursor: "pointer", fontWeight: 600, marginBottom: 12, fontFamily: "var(--font)" };
const title = { fontSize: 26, fontWeight: 800, marginBottom: 20 };
const card = { background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 14, padding: 22 };
const sectionTitle = { fontSize: 15, fontWeight: 700, margin: 0 };
const hint = { fontSize: 13, color: "var(--text-muted)", margin: "8px 0 12px" };
const row = { padding: "10px 0", borderBottom: "1px solid var(--border)" };
const linkBtn = { background: "none", border: "none", color: "var(--accent-blue)", cursor: "pointer", fontSize: 12, fontWeight: 600 };
