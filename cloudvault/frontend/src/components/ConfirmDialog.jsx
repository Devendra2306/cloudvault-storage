export default function ConfirmDialog({ title, message, onConfirm, onCancel, danger = false, confirmLabel }) {
  return (
    <div className="modal-backdrop" style={{ zIndex: 1700 }} onClick={onCancel}>
      <div className="modal-card" role="alertdialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div style={{ fontSize: 36, textAlign: "center", marginBottom: 16 }}>{danger ? "⚠️" : "❓"}</div>
        <h3 style={{ color: "var(--text)", fontFamily: "var(--font)", fontWeight: 700, fontSize: 18, textAlign: "center", marginBottom: 8 }}>{title}</h3>
        <p style={{ color: "var(--text-secondary)", fontFamily: "var(--font)", fontSize: 14, textAlign: "center", marginBottom: 28, lineHeight: 1.5 }}>{message}</p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          <button type="button" onClick={onCancel} className="btn-secondary">Cancel</button>
          <button type="button" onClick={onConfirm} className="btn-primary" style={danger ? { background: "var(--danger)", boxShadow: "0 10px 28px rgba(248,113,113,.25)" } : undefined}>
            {confirmLabel || (danger ? "Delete" : "Confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}
