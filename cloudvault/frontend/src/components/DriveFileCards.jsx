import { fmt, timeAgo, fileIcon, isPreviewable } from "../lib/fileTypes.js";
import FileActionsMenu from "./FileActionsMenu.jsx";
import AuthenticatedImage from "./AuthenticatedImage.jsx";

function TagChips({ tags }) {
  if (!tags?.length) return null;
  return (
    <div style={{ display: "flex", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
      {tags.slice(0, 3).map((t) => (
        <span key={t} style={{ fontSize: 10, padding: "2px 6px", borderRadius: 6, background: "rgba(240,22,58,.12)", color: "var(--accent)", fontWeight: 600 }}>{t}</span>
      ))}
    </div>
  );
}

// ── File Card (List View) ─────────────────────────────────────────────────────
function QuickAction({ label, onClick, tone = "neutral", disabled = false }) {
  const toneClass = tone === "accent" ? "accent" : tone === "blue" ? "blue" : "";
  return (
    <button
      type="button"
      className={`quick-action-btn ${toneClass}`.trim()}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onClick();
      }}
    >
      {label}
    </button>
  );
}

export function FileCardList({ file, onDelete, onShare, onPreview, onRename, onDownload, onMove, onCopy, onTags, onEdit, onPrint, onAnnotate, onStar }) {
  return (
    <div className="file-list-card">
      <div style={{ fontSize: 34, flexShrink: 0, width: 48, height: 48, borderRadius: 14, background: "rgba(56,189,248,.1)", display: "flex", alignItems: "center", justifyContent: "center" }}>{fileIcon(file.mimeType)}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ color: "var(--text)", fontWeight: 800, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{file.name}</div>
        <div style={{ color: "var(--text-muted)", fontSize: 12, marginTop: 3 }}>{fmt(file.size)} · {timeAgo(file.createdAt)}</div>
        <TagChips tags={file.tags} />
      </div>
      <div className="file-list-actions">
        <QuickAction label="Preview" disabled={!isPreviewable(file.mimeType)} onClick={() => onPreview(file)} tone="blue" />
        <QuickAction label="Download" onClick={() => onDownload(file)} />
        <QuickAction label="Share" onClick={() => onShare(file)} tone="accent" />
        <QuickAction label="Rename" onClick={() => onRename(file)} />
        <FileActionsMenu file={file} onMove={onMove} onCopy={onCopy} onTags={onTags} onEdit={onEdit} onDelete={onDelete} onPrint={onPrint} onAnnotate={onAnnotate} onStar={onStar} />
      </div>
    </div>
  );
}

// ── File Card (Grid View) ─────────────────────────────────────────────────────
export function FileCardGrid({ file, token, onDelete, onShare, onPreview, onRename, onDownload, onMove, onCopy, onTags, onEdit, onPrint, onAnnotate, onStar }) {
  const hasThumbnail = file.mimeType?.startsWith("image/") || file.mimeType === "application/pdf";

  return (
    <div
      className="glass-card mega-file-card"
      style={{
        borderRadius: 12, overflow: "hidden",
        display: "flex", flexDirection: "column",
      }}
    >
      {/* Thumbnail area */}
      <div style={{
        height: 170, display: "flex", alignItems: "center", justifyContent: "center",
        background: "linear-gradient(135deg, rgba(217,0,7,.08), rgba(20,20,20,.95))", borderBottom: "1px solid var(--border)",
        position: "relative", overflow: "hidden"
      }}>
        {hasThumbnail ? (
          <AuthenticatedImage fileId={file.id} token={token} alt={file.name} mimeType={file.mimeType} />
        ) : (
          <div style={{ fontSize: 56, display: "flex" }}>{fileIcon(file.mimeType)}</div>
        )}
        <div style={{
          position: "absolute", right: 8, bottom: 8, fontSize: 10, fontWeight: 700,
          background: "var(--bg-card)", color: "var(--text)", padding: "2px 6px", borderRadius: 6
        }}>
          {fmt(file.size)}
        </div>
        <div style={{ position: "absolute", right: 10, top: 10 }}>
          <FileActionsMenu file={file} onMove={onMove} onCopy={onCopy} onTags={onTags} onEdit={onEdit} onDelete={onDelete} onPrint={onPrint} onAnnotate={onAnnotate} onStar={onStar} />
        </div>
      </div>
      {/* Info */}
      <div style={{ padding: "14px" }}>
        <div style={{ color: "var(--text)", fontWeight: 800, fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginBottom: 5 }}>{file.name}</div>
        <div style={{ color: "var(--text-muted)", fontSize: 11 }}>{fmt(file.size)} · {timeAgo(file.createdAt)}</div>
        <TagChips tags={file.tags} />
        <div className="grid-actions" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 12 }}>
          <QuickAction label="Preview" disabled={!isPreviewable(file.mimeType)} onClick={() => onPreview(file)} tone="blue" />
          <QuickAction label="Share" onClick={() => onShare(file)} tone="accent" />
          <QuickAction label="Download" onClick={() => onDownload(file)} />
          <QuickAction label="Rename" onClick={() => onRename(file)} />
        </div>
      </div>
    </div>
  );
}
