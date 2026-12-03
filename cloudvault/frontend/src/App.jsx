import { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from "react";
import { BRAND } from "./lib/constants.js";
import { apiFetch, payloadList, downloadFileWithProgress, triggerBrowserDownload } from "./lib/api.js";
import { fmt, timeAgo, FILE_FILTERS } from "./lib/fileTypes.js";
import "./styles/global.css";
import LandingPage from "./components/LandingPage.jsx";
import AuthScreen from "./components/AuthScreen.jsx";
import PreviewModal from "./components/PreviewModal.jsx";
import TrashView from "./components/TrashView.jsx";
import MoveCopyDialog from "./components/MoveCopyDialog.jsx";
import TagsDialog from "./components/TagsDialog.jsx";
import ShareModal from "./components/ShareModal.jsx";
import StorageDashboard from "./components/StorageDashboard.jsx";
import PrintCodeModal from "./components/PrintCodeModal.jsx";
import AdminPanel from "./components/AdminPanel.jsx";
import ConfirmDialog from "./components/ConfirmDialog.jsx";
import { FileCardGrid, FileCardList } from "./components/DriveFileCards.jsx";
import { FileListSkeleton } from "./components/Skeleton.jsx";
import useCloudVaultRoutes from "./hooks/useCloudVaultRoutes.js";
import { useDebounce } from "./hooks/useDebounce.js";
import { Folder, ShieldCheck, Trash2, Box, Activity, Settings, Search, ChevronRight, HardDrive, LayoutGrid, Share2, Upload, List, Moon, Sun, Menu } from "lucide-react";

import useDriveUpload from "./hooks/useDriveUpload.js";
import { buildFolderTree } from "./lib/folders.js";
import { AccountProvider, useAccount } from "./context/AccountContext.jsx";
import ProfileMenu from "./components/ProfileMenu.jsx";
import TrialBanner from "./components/TrialBanner.jsx";
import VerifyEmailBanner from "./components/VerifyEmailBanner.jsx";
import VerifyEmailPage from "./pages/VerifyEmailPage.jsx";
import NotificationBell from "./components/NotificationBell.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import SharedLinkPage from "./pages/SharedLinkPage.jsx";
import CloudVaultAssistant from "./components/CloudVaultAssistant.jsx";
import "./styles/drive.css";

const ImageEditorModal = lazy(() => import("./components/ImageEditorModal.jsx"));
const ProfilePage = lazy(() => import("./pages/ProfilePage.jsx"));
const SettingsPage = lazy(() => import("./pages/SettingsPage.jsx"));
const SecurityPage = lazy(() => import("./pages/SecurityPage.jsx"));
const BillingPage = lazy(() => import("./pages/BillingPage.jsx"));
const HelpPage = lazy(() => import("./pages/HelpPage.jsx"));
const ActivityPage = lazy(() => import("./pages/ActivityPage.jsx"));
const FileListPage = lazy(() => import("./pages/FileListPage.jsx"));

function PageLoader() {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: 48 }}>
      <Spinner size={28} />
    </div>
  );
}

function Toast({ msg, type, onClose }) {
  useEffect(() => {
    const t = setTimeout(onClose, 3500);
    return () => clearTimeout(t);
  }, [onClose]);
  const bg = type === "error" ? "var(--danger)" : type === "success" ? "var(--accent)" : "var(--accent-blue)";
  return (
    <div className="toast" role="alert" aria-live="polite" style={{
      position: "fixed", bottom: 32, right: 32, zIndex: 9999,
      background: bg, color: "var(--text)", padding: "14px 24px", borderRadius: "var(--radius)",
      fontFamily: "var(--font)", fontWeight: 600, fontSize: 14,
      boxShadow: "var(--shadow)", animation: "slideUp .3s cubic-bezier(.4,0,.2,1)",
      display: "flex", alignItems: "center", gap: 10, maxWidth: 420
    }}>
      <span>{type === "error" ? "✕" : type === "success" ? "✓" : "ℹ"}</span>
      <span style={{ flex: 1 }}>{msg}</span>
      <span onClick={onClose} style={{ cursor: "pointer", opacity: .7, fontSize: 18, lineHeight: 1 }}>×</span>
    </div>
  );
}

function Spinner({ size = 22, color = "var(--accent)" }) {
  return <div style={{ width: size, height: size, border: `3px solid var(--border)`, borderTopColor: color, borderRadius: "50%", animation: "spin 0.7s linear infinite", display: "inline-block" }} />;
}

function ProgressBar({ value }) {
  const color = value > 85 ? "var(--danger)" : value > 60 ? "var(--accent-amber)" : "var(--accent)";
  return (
    <div style={{ background: "var(--border)", borderRadius: 99, height: 6, overflow: "hidden", width: "100%" }}>
      <div style={{ width: `${value}%`, height: "100%", background: color, borderRadius: 99, transition: "width .5s ease" }} />
    </div>
  );
}

function DownloadManager({ jobs, history }) {
  if (!jobs.length && !history.length) return null;
  return (
    <div className="transfer-panel">
      <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong style={{ fontSize: 13 }}>Transfers</strong>
        <span style={{ fontSize: 11, background: "var(--mega-red)", color: "var(--text)", padding: "2px 8px", borderRadius: 99, fontWeight: 700 }}>
          {jobs.filter(j => j.status === "downloading").length}
        </span>
      </div>
      <div style={{ maxHeight: 260, overflow: "auto", padding: 12 }}>
        {jobs.map((job) => (
          <div key={job.id} style={{ marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12, marginBottom: 6 }}>
              <span style={{ color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{job.name}</span>
              <span style={{ color: job.status === "failed" ? "var(--danger)" : "var(--accent-blue)", fontWeight: 800 }}>{job.status === "failed" ? "Failed" : `${job.percent}%`}</span>
            </div>
            <ProgressBar value={job.percent} />
          </div>
        ))}
        {history.length > 0 && (
          <>
            <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 800, margin: "10px 0 8px", textTransform: "uppercase" }}>Recent downloads</div>
            {history.slice(0, 4).map((item) => (
              <div key={item.id} style={{ padding: "8px 0", borderTop: "1px solid var(--border)" }}>
                <div style={{ fontSize: 12, color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>{timeAgo(item.downloadedAt)}</div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

// ── Confirm Dialog ────────────────────────────────────────────────────────────
// ── Rename Dialog ─────────────────────────────────────────────────────────────
function RenameDialog({ file, onRename, onCancel }) {
  const [name, setName] = useState(file.name);
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current?.select(); }, []);
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div style={{ fontSize: 32, textAlign: "center", marginBottom: 12 }}>✏️</div>
        <h3 style={{ color: "var(--text)", fontFamily: "var(--font)", fontWeight: 700, fontSize: 18, textAlign: "center", marginBottom: 20 }}>Rename File</h3>
        <input ref={inputRef} value={name} onChange={e => setName(e.target.value)}
          onKeyDown={e => e.key === "Enter" && onRename(name)}
          className="input-field"
          style={{ marginBottom: 20 }}
        />
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button type="button" onClick={onCancel} className="btn-secondary">Cancel</button>
          <button type="button" onClick={() => onRename(name)} className="btn-primary">Rename</button>
        </div>
      </div>
    </div>
  );
}

function StorageWarning({ account, onManage }) {
  if (!account?.storageWarning) return null;
  const critical = account.storageWarning === "critical";
  return (
    <div style={{
      padding: "10px 20px",
      background: critical ? "rgba(255,77,77,.12)" : "rgba(246,179,71,.12)",
      borderBottom: `1px solid ${critical ? "var(--danger)" : "var(--accent-amber)"}`,
      display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap",
      fontSize: 13, fontFamily: "var(--font)",
    }}>
      <span>{critical ? "Storage almost full (95%+)." : "Storage over 80% full."}</span>
      <button type="button" onClick={onManage} className="btn-primary" style={{ padding: "6px 14px", fontSize: 13 }}>
        Manage storage
      </button>
    </div>
  );
}

function DriveHero({ stats, storagePercent }) {
  if (!stats.storageQuota) return null;
  return (
    <section className="drive-storage-summary" aria-label="Storage usage">
      <span>Storage</span>
      <progress value={storagePercent} max={100} aria-label="Storage used" />
      <span>{fmt(stats.storageUsed)} of {fmt(stats.storageQuota)}</span>
    </section>
  );
}
function AccountChrome({ children, onNavigate, onSignOut, onUpgrade, transferActive = false }) {
  const { account, notifications, unreadCount, markAllRead } = useAccount();
  return (
    <>
      <VerifyEmailBanner account={account} onOpenSettings={() => onNavigate("settings")} />
      <TrialBanner account={account} onUpgrade={onUpgrade} />
      <StorageWarning account={account} onManage={() => onNavigate("billing")} />
      <header className="account-header mega-top-bar">
        <NotificationBell notifications={notifications} unreadCount={unreadCount} onMarkAllRead={markAllRead} />
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <ProfileMenu account={account} onNavigate={onNavigate} onSignOut={onSignOut} />
        </div>
      </header>
      <CloudVaultAssistant elevated={transferActive} />
      {children}
    </>
  );
}

function useViewport() {
  const [width, setWidth] = useState(() => window.innerWidth);

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return {
    width,
    isMobile: width <= 768,
    isSmall: width <= 520,
  };
}

function CustomSelect({ value, onChange, options, style }) {
  const [open, setOpen] = useState(false);
  const label = options.find(o => o.value === value)?.label || value;
  return (
    <div style={{ position: "relative", ...style }}>
      <button type="button" onClick={() => setOpen(!open)} className="select-field" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, width: "100%" }}>
        <span>{label}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ transform: open ? "rotate(180deg)" : "none", transition: "0.2s", opacity: 0.5 }}><path d="M6 9l6 6 6-6"/></svg>
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 150 }} />
          <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, minWidth: "100%", background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 12, boxShadow: "0 12px 40px rgba(0,0,0,0.35)", zIndex: 151, overflow: "hidden", animation: "fadeIn 0.15s ease" }}>
            {options.map(o => (
              <button key={o.value} type="button" onClick={() => { onChange(o.value); setOpen(false); }} style={{ display: "block", width: "100%", padding: "10px 14px", border: "none", background: o.value === value ? "rgba(59,130,246,0.12)" : "transparent", color: "var(--text)", fontFamily: "var(--font)", fontSize: 13, fontWeight: o.value === value ? 600 : 500, cursor: "pointer", textAlign: "left", transition: "background 0.15s", whiteSpace: "nowrap" }} onMouseEnter={e => { if (o.value !== value) e.currentTarget.style.background = "var(--bg-card-hover)"; }} onMouseLeave={e => { e.currentTarget.style.background = o.value === value ? "rgba(59,130,246,0.12)" : "transparent"; }}>
                {o.label}{o.value === value && <span style={{ marginLeft: 8, color: "var(--accent-blue)" }}>✓</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ── Main App ──────────────────────────────────────────────────────────────────
export default function CloudVault() {
  const [token, setToken] = useState(() => localStorage.getItem("cv_token") || sessionStorage.getItem("cv_token") || "");
  const {
    screen, setScreen, authMode, verifyEmailToken, resetPasswordToken, shareToken,
    activeView, setActiveView, appPage, setAppPage,
  } = useCloudVaultRoutes(token);
  const [pendingVerification, setPendingVerification] = useState(null);
  const [files, setFiles] = useState([]);
  const [folders, setFolders] = useState([]);
  const [stats, setStats] = useState({ totalFiles: 0, storageUsed: 0, storageQuota: 0, totalFolders: 0 });
  const [currentFolder, setCurrentFolder] = useState(null);
  const [folderPath, setFolderPath] = useState([]);
  const [search, setSearch] = useState("");
  const [downloadProgress, setDownloadProgress] = useState(null);
  const [downloadJobs, setDownloadJobs] = useState([]);
  const [downloadHistory, setDownloadHistory] = useState(() => {
    try { return JSON.parse(localStorage.getItem("cv_downloadHistory") || "[]"); } catch { return []; }
  });
  const [toast, setToast] = useState(null);
  const [preview, setPreview] = useState(null);
  const [newFolderName, setNewFolderName] = useState("");
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [viewMode, setViewMode] = useState(() => localStorage.getItem("cv_viewMode") || "list");
  const [fileFilter, setFileFilter] = useState("all");
  const [theme, setTheme] = useState(() => localStorage.getItem("cv_theme") || "dark");
  const [confirm, setConfirm] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState("desc");
  const [tagFilter, setTagFilter] = useState("");
  const [allTags, setAllTags] = useState([]);
  const [filePage, setFilePage] = useState(1);
  const [hasMoreFiles, setHasMoreFiles] = useState(false);
  const [loading, setLoading] = useState(false);
  const [allFoldersFlat, setAllFoldersFlat] = useState([]);
  const [trashedFiles, setTrashedFiles] = useState([]);
  const [trashedFolders, setTrashedFolders] = useState([]);
  const [usageDetail, setUsageDetail] = useState(null);
  const [moveCopy, setMoveCopy] = useState(null);
  const [sharingFile, setSharingFile] = useState(null);
  const [tagsEditor, setTagsEditor] = useState(null);
  const [editingImage, setEditingImage] = useState(null);
  const [printCode, setPrintCode] = useState(null);
  const [userRole, setUserRole] = useState("user");
  const [adminUsers, setAdminUsers] = useState([]);
  const [systemHealth, setSystemHealth] = useState(null);
  const [recentFiles, setRecentFiles] = useState([]);
  const [starredFiles, setStarredFiles] = useState([]);
  const [sharedFiles, setSharedFiles] = useState(null);
  const [sharedError, setSharedError] = useState(false);
  const debouncedSearch = useDebounce(search, 400);
  const { isMobile, isSmall } = useViewport();
  const fileInput = useRef();
  const folderInput = useRef();

  const notify = useCallback((msg, type = "info") => setToast({ msg, type }), []);

  const api = useCallback(
    (path, opts) => apiFetch(path, opts, token),
    [token]
  );

  const refresh = useCallback(async (page = 1, append = false) => {
    if (!token) return;
    setLoading(true);
    try {
      if (activeView === "trash") {
        const trash = await api("/trash");
        setTrashedFiles(payloadList(trash, "files"));
        setTrashedFolders(payloadList(trash, "folders"));
        setLoading(false);
        return;
      }
      if (activeView === "admin") {
        const [usersRes, analytics] = await Promise.all([
          api("/admin/users?limit=50"),
          api("/admin/analytics").catch(() => null),
        ]);
        setAdminUsers(payloadList(usersRes, "users"));
        setSystemHealth(analytics);
        setLoading(false);
        return;
      }
      if (activeView === "dashboard") {
        const st = await api("/storage/usage");
        setUsageDetail(st);
        setStats({
          totalFiles: st.fileCount ?? 0,
          storageUsed: st.storageUsed ?? 0,
          storageQuota: st.storageQuota ?? 0,
          totalFolders: st.folderCount ?? 0,
        });
        setLoading(false);
        return;
      }

      const params = new URLSearchParams();
      if (currentFolder) params.set("folderId", currentFolder);
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (tagFilter) params.set("tag", tagFilter);
      params.set("sortBy", sortBy);
      params.set("sortOrder", sortOrder);
      params.set("page", String(page));
      params.set("limit", "30");

      const [f, fo, st, tagsRes, allFo] = await Promise.all([
        api(`/files?${params}`),
        api(`/folders?${currentFolder ? `parentId=${currentFolder}` : ""}`),
        api("/storage/usage"),
        api("/files/tags").catch(() => ({ tags: [] })),
        api("/folders?all=true").catch(() => ({ folders: [] })),
      ]);
      const fileList = payloadList(f, "files");
      const folderList = payloadList(fo, "folders");
      setFiles(append ? (prev) => [...prev, ...fileList] : fileList);
      setFolders(folderList);
      setAllTags(tagsRes?.tags || []);
      setAllFoldersFlat(payloadList(allFo, "folders"));
      setHasMoreFiles((f?.pagination?.page || 1) < (f?.pagination?.totalPages || 1));
      setFilePage(page);
      setStats({
        totalFiles: st.fileCount ?? fileList.length,
        storageUsed: st.storageUsed ?? 0,
        storageQuota: st.storageQuota ?? 0,
        totalFolders: st.folderCount ?? folderList.length,
      });
    } catch (err) {
      console.error("Refresh failed:", err);
      const msg = err.message.toLowerCase();
      if (msg.includes("credential") || msg.includes("unauthorized") || msg.includes("token")) {
        localStorage.removeItem("cv_token");
        localStorage.removeItem("cv_refreshToken");
        localStorage.removeItem("cv_user");
        sessionStorage.removeItem("cv_token");
        sessionStorage.removeItem("cv_refreshToken");
        sessionStorage.removeItem("cv_user");
        setToken("");
        setScreen("landing");
      } else {
        notify(err.message, "error");
      }
    }
    setLoading(false);
  }, [token, currentFolder, debouncedSearch, tagFilter, sortBy, sortOrder, activeView, api, notify]);

  useEffect(() => { refresh(1, false); }, [refresh]);

  useEffect(() => {
    api("/users/me").then((u) => setUserRole(u?.role || "user")).catch(() => {});
  }, [token, api]);

  useEffect(() => {
    if (!token || activeView === "drive" || activeView === "trash" || activeView === "dashboard" || activeView === "admin") return;
    const load = async () => {
      try {
        if (activeView === "recent") {
          const d = await api("/dashboard");
          setRecentFiles(d.recentFiles || []);
        } else if (activeView === "starred") {
          const d = await api("/files?isStarred=true&limit=50");
          setStarredFiles(payloadList(d, "files"));
        }
      } catch { /* sidebar lists are optional */ }
    };
    load();
  }, [token, activeView, api]);

  const loadSharedFiles = useCallback(async () => {
    if (!token) return;
    setSharedError(false);
    try {
      const items = await api("/shares/received");
      setSharedFiles(items);
    } catch {
      setSharedError(true);
    }
  }, [api, token]);

  useEffect(() => { loadSharedFiles(); }, [activeView, loadSharedFiles]);

  useEffect(() => { localStorage.setItem("cv_viewMode", viewMode); }, [viewMode]);
  useEffect(() => { localStorage.setItem("cv_theme", theme); }, [theme]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        const searchInput = document.querySelector(".search-input-animated");
        if (searchInput) searchInput.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    const onTokenRefresh = (e) => {
      if (e.detail?.token) setToken(e.detail.token);
    };
    window.addEventListener("cv-token-refreshed", onTokenRefresh);
    return () => window.removeEventListener("cv-token-refreshed", onTokenRefresh);
  }, []);

  const handleAuth = (accessToken, refreshToken, user, userObj, persist = true) => {
    if (!accessToken && userObj?.email) {
      // Registration successful - redirect to verify email
      setPendingVerification(userObj);
      setScreen("verify-email");
      return;
    }
    if (!accessToken) return;
    const durableStorage = persist ? localStorage : sessionStorage;
    const transientStorage = persist ? sessionStorage : localStorage;
    durableStorage.setItem("cv_token", accessToken);
    transientStorage.removeItem("cv_token");
    if (refreshToken) durableStorage.setItem("cv_refreshToken", refreshToken);
    transientStorage.removeItem("cv_refreshToken");
    const label = typeof user === "string" ? user : userObj?.fullName || userObj?.email;
    durableStorage.setItem("cv_user", label || "");
    transientStorage.removeItem("cv_user");
    if (userObj?.avatarUrl) durableStorage.setItem("cv_avatar", userObj.avatarUrl);
    setToken(accessToken);
    setScreen("app");
  };

  const handleDownload = async (file) => {
    const jobId = `${file.id}-${Date.now()}`;
    setDownloadProgress({ name: file.name, percent: 0 });
    setDownloadJobs((jobs) => [{ id: jobId, name: file.name, percent: 0, status: "downloading" }, ...jobs].slice(0, 6));
    try {
      const blob = await downloadFileWithProgress(file.id, token, {
        onProgress: (percent) => {
          setDownloadProgress({ name: file.name, percent });
          setDownloadJobs((jobs) => jobs.map((job) => job.id === jobId ? { ...job, percent } : job));
        },
      });
      triggerBrowserDownload(blob, file.name);
      const historyItem = { id: jobId, name: file.name, size: file.size, downloadedAt: new Date().toISOString() };
      setDownloadHistory((items) => {
        const next = [historyItem, ...items].slice(0, 12);
        localStorage.setItem("cv_downloadHistory", JSON.stringify(next));
        return next;
      });
      setDownloadJobs((jobs) => jobs.map((job) => job.id === jobId ? { ...job, percent: 100, status: "complete" } : job));
      notify(`Downloaded "${file.name}"`, "success");
    } catch (e) {
      setDownloadJobs((jobs) => jobs.map((job) => job.id === jobId ? { ...job, status: "failed" } : job));
      notify(e.message, "error");
    }
    setDownloadProgress(null);
  };

  const logout = async () => {
    try {
      const refreshToken = localStorage.getItem("cv_refreshToken") || sessionStorage.getItem("cv_refreshToken");
      await api("/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken })
      });
    } catch { /* Ignore logout errors */ }
    localStorage.removeItem("cv_token");
    localStorage.removeItem("cv_refreshToken");
    localStorage.removeItem("cv_user");
    sessionStorage.removeItem("cv_token");
    sessionStorage.removeItem("cv_refreshToken");
    sessionStorage.removeItem("cv_user");
    setToken("");
    setScreen("landing");
  };

  const { uploading, uploadProgress, uploadFiles } = useDriveUpload({
    token, api, currentFolder, notify, onComplete: () => refresh(1, false),
  });

  const requestDeleteFile = (file) => {
    setConfirm({
      title: "Delete File",
      message: `Move "${file.name}" to trash? You can restore it later from the Trash view.`,
      danger: true,
      onConfirm: async () => {
        setConfirm(null);
        try { await api(`/files/${file.id}`, { method: "DELETE" }); refresh(); notify("File deleted", "success"); }
        catch (e) { notify(e.message, "error"); }
      }
    });
  };

  const handleToggleStar = async (file) => {
    try {
      const nextStarred = !file.isStarred;
      const res = await api(`/files/${file.id}`, {
        method: "PUT",
        body: JSON.stringify({ isStarred: nextStarred }),
      });
      if (res.success) {
        notify(nextStarred ? "File starred ⭐" : "File unstarred", "success");
        setFiles((prev) => prev.map((f) => (f.id === file.id ? { ...f, isStarred: nextStarred } : f)));
        if (activeView === "starred") {
          setStarredFiles((prev) => prev.filter((f) => f.id !== file.id));
        }
      }
    } catch (e) {
      notify(e.message || "Failed to update star", "error");
    }
  };

  const requestDeleteFolder = (folder) => {
    setConfirm({
      title: "Delete Folder",
      message: `Delete folder "${folder.name}" and all its contents? This cannot be undone.`,
      danger: true,
      onConfirm: async () => {
        setConfirm(null);
        try { await api(`/folders/${folder.id}`, { method: "DELETE" }); refresh(); notify("Folder deleted", "success"); }
        catch (e) { notify(e.message, "error"); }
      }
    });
  };

  const handleShare = async (file, payload) => {
    return api(`/files/${file.id}/share`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  };

  const moveFile = async (file, { targetFolderId }) => {
    try {
      await api(`/files/${file.id}/move`, {
        method: "POST",
        body: JSON.stringify({ targetFolderId }),
      });
      setMoveCopy(null);
      refresh(1, false);
      notify("File moved", "success");
    } catch (e) { notify(e.message, "error"); }
  };

  const copyFile = async (file, { targetFolderId, newName }) => {
    try {
      await api(`/files/${file.id}/copy`, {
        method: "POST",
        body: JSON.stringify({ targetFolderId, newName: newName !== file.name ? newName : undefined }),
      });
      setMoveCopy(null);
      refresh(1, false);
      notify("File copied", "success");
    } catch (e) { notify(e.message, "error"); }
  };

  const saveTags = async (file, tags) => {
    try {
      await api(`/files/${file.id}`, {
        method: "PUT",
        body: JSON.stringify({ tags }),
      });
      setTagsEditor(null);
      refresh(1, false);
      notify("Tags updated", "success");
    } catch (e) { notify(e.message, "error"); }
  };

  const restoreTrashFile = async (id) => {
    try {
      await api(`/trash/files/${id}/restore`, { method: "POST" });
      refresh(1, false);
      notify("File restored", "success");
    } catch (e) { notify(e.message, "error"); }
  };

  const restoreTrashFolder = async (id) => {
    try {
      await api(`/trash/folders/${id}/restore`, { method: "POST" });
      refresh(1, false);
      notify("Folder restored", "success");
    } catch (e) { notify(e.message, "error"); }
  };

  const permanentDelete = (file) => {
    setConfirm({
      title: "Delete forever",
      message: `"${file.name}" will be permanently deleted. This cannot be undone.`,
      danger: true,
      onConfirm: async () => {
        setConfirm(null);
        try {
          await api(`/files/${file.id}/permanent`, { method: "DELETE" });
          refresh(1, false);
          notify("File permanently deleted", "success");
        } catch (e) { notify(e.message, "error"); }
      },
    });
  };

  const emptyTrash = () => {
    setConfirm({
      title: "Empty trash",
      message: "All items in trash will be permanently deleted.",
      danger: true,
      onConfirm: async () => {
        setConfirm(null);
        try {
          await api("/trash/empty", { method: "POST" });
          refresh(1, false);
          notify("Trash emptied", "success");
        } catch (e) { notify(e.message, "error"); }
      },
    });
  };

  const renameFile = async (file, newName) => {
    if (!newName.trim() || newName === file.name) { setRenaming(null); return; }
    try {
      await api(`/files/${file.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName })
      });
      refresh();
      notify("File renamed", "success");
    } catch (e) { notify(e.message, "error"); }
    setRenaming(null);
  };

  const createFolder = async () => {
    if (!newFolderName.trim()) return;
    try {
      await api("/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newFolderName, parentId: currentFolder })
      });
      refresh();
      notify("Folder created!", "success");
    } catch (e) { notify(e.message, "error"); }
    setNewFolderName(""); setShowNewFolder(false);
  };

  const openFolder = (folder) => {
    setCurrentFolder(folder.id);
    setFolderPath(p => [...p, folder]);
    setSidebarOpen(false);
  };

  const navToIndex = (idx) => {
    if (idx === -1) { setCurrentFolder(null); setFolderPath([]); }
    else { setCurrentFolder(folderPath[idx].id); setFolderPath(p => p.slice(0, idx + 1)); }
  };

  const onDrop = (e) => {
    e.preventDefault(); setDragging(false);
    if (e.dataTransfer.files.length > 0) uploadFiles(e.dataTransfer.files);
  };

  const filteredFiles = useMemo(() => {
    const filter = FILE_FILTERS.find(f => f.key === fileFilter);
    if (!filter || filter.key === "all") return files;
    return files.filter(f => filter.test(f.mimeType || ""));
  }, [files, fileFilter]);

  const storageLimit = stats.storageQuota;
  const storagePercent = storageLimit ? Math.min(100, (stats.storageUsed / storageLimit) * 100) : 0;

  const exitAuthFlow = () => {
    setPendingVerification(null);
    setScreen("auth", { replace: true });
  };

  if (screen === "verify-email") {
    return (
      <VerifyEmailPage
        token={verifyEmailToken}
        email={pendingVerification?.email}
        onVerified={exitAuthFlow}
        onBack={exitAuthFlow}
      />
    );
  }

  if (screen === "reset-password") {
    return <ResetPassword token={resetPasswordToken} onBack={exitAuthFlow} />;
  }

  if (screen === "shared-link") {
    return <div data-theme={theme} className="app-shell"><SharedLinkPage token={shareToken} /></div>;
  }

  if (!token) {
    if (screen === "auth") {
      return (
        <AuthScreen
          key={authMode}
          initialMode={authMode}
          onAuth={handleAuth}
          onNeedsVerification={(user) => {
            setPendingVerification(user);
            setScreen("verify-email");
          }}
          onBack={() => setScreen("landing")}
        />
      );
    }
    return (
      <LandingPage
        view={screen}
        onNavigate={(page) => {
          setScreen(page);
          window.scrollTo(0, 0);
        }}
        onGetStarted={() => setScreen("register")}
        onLogin={() => setScreen("auth")}
        onSignUp={() => setScreen("register")}
      />
    );
  }

  const FileCard = viewMode === "grid" ? FileCardGrid : FileCardList;

  return (
    <AccountProvider token={token}>
    <AccountChrome
      transferActive={downloadJobs.length > 0 || downloadHistory.length > 0}
      onNavigate={setAppPage}
      onSignOut={logout}
      onUpgrade={() => setAppPage("billing")}
    >
    <div data-theme={theme} className="app-shell">

      {/* Mobile hamburger */}
      <button type="button" className="mobile-menu-button" aria-label="Open navigation menu" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(v => !v)}><Menu size={20} /></button>

      {/* Sidebar Overlay for mobile */}
      {sidebarOpen && isMobile && (
        <div onClick={() => setSidebarOpen(false)} style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", zIndex: 99
        }} />
      )}

      {/* Sidebar */}
      <div className={`sidebar ${sidebarOpen ? "open" : ""}`} style={{
        position: "fixed", left: 0, top: 0, bottom: 0, width: 280,
        background: "var(--bg-card)", borderRight: "1px solid var(--border)",
        display: "flex", flexDirection: "column", zIndex: 100,
        transition: "transform .3s cubic-bezier(.4,0,.2,1)",
        ...(isMobile ? { transform: sidebarOpen ? "translateX(0)" : "translateX(-100%)" } : {})
      }}>
        {/* Header / Logo */}
        <div style={{ padding: "20px 24px", display: "flex", alignItems: "center", gap: 12, borderBottom: "1px solid var(--border)" }}>
          <img src={BRAND.logoImage} width={36} height={36} alt="" />
          <strong style={{ fontSize: 18, color: "var(--text)" }}>{BRAND.name}</strong>
        </div>

        {/* Scrollable Content */}
        <div style={{ flex: 1, overflowY: "auto", padding: "20px 16px", display: "flex", flexDirection: "column", gap: 24 }} className="hide-scrollbar">
          
          {/* My Drive */}
          <div>
            <button type="button" onClick={() => { setActiveView("drive"); setFileFilter("all"); setCurrentFolder(null); setFolderPath([]); setSidebarOpen(false); }} className={`nav-item-new ${activeView === "drive" && fileFilter === "all" && !currentFolder ? "active" : ""}`} style={{ fontSize: 14, fontWeight: 700 }}>
              <HardDrive size={18} /> <span>My Drive</span>
            </button>
          </div>

          {/* Folders */}
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, padding: "0 8px" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", display: "flex", alignItems: "center", gap: 6 }}>
                <Folder size={14} /> Folders ({stats.totalFolders})
              </div>
            </div>
            {stats.totalFolders === 0 ? (
              <div style={{ fontSize: 13, color: "var(--text-muted)", padding: "8px", fontStyle: "italic" }}>No folders yet</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {folders.slice(0, 4).map(f => (
                  <button key={f.id} type="button" onClick={() => { setCurrentFolder(f.id); setFolderPath(p => [...p, f]); setActiveView("drive"); setSidebarOpen(false); }} className="nav-item-new">
                    <Folder size={16} color="#60a5fa" />
                    <span>{f.name}</span>
                  </button>
                ))}
                {folders.length > 4 && (
                  <button type="button" className="nav-item-new" style={{ color: "var(--text-muted)" }}>
                    <ChevronRight size={16} /> <span>View all folders</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className={`nav-item-new ${activeView === "shared" && !appPage ? "active" : ""}`}
            onClick={() => { setActiveView("shared"); setSidebarOpen(false); }}
          >
            <Share2 size={18} /> Shared with me
            {sharedFiles && <span className="shared-count">{sharedFiles.length}</span>}
          </button>

          {/* Utilities */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 12, padding: "0 8px", display: "flex", alignItems: "center", gap: 6 }}>
              <Settings size={14} /> Utilities
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <button type="button" onClick={() => { setActiveView("trash"); setSidebarOpen(false); }} className={`nav-item-new ${activeView === "trash" ? "active" : ""}`}>
                <Trash2 size={16} /> <span>Trash</span>
              </button>
              {userRole === "admin" && <button type="button" onClick={() => { setActiveView("admin"); setSidebarOpen(false); }} className={`nav-item-new ${activeView === "admin" ? "active" : ""}`}>
                <Box size={16} /> <span>Admin</span>
              </button>}
              <button type="button" onClick={() => { setActiveView("activity"); setSidebarOpen(false); }} className={`nav-item-new ${activeView === "activity" ? "active" : ""}`}>
                <Activity size={16} /> <span>Activity Log</span>
              </button>
              <button type="button" onClick={() => { setActiveView("dashboard"); setSidebarOpen(false); }} className={`nav-item-new ${activeView === "dashboard" ? "active" : ""}`}>
                <LayoutGrid size={16} /> <span>Storage Dashboard</span>
              </button>
            </div>
          </div>

        </div>

        {/* Footer / Storage */}
        <div style={{ padding: "20px 16px", borderTop: "1px solid var(--border)", background: "var(--bg-card)" }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", display: "flex", alignItems: "center", gap: 6, marginBottom: 12 }}>
            <HardDrive size={15} color="#3b82f6" /> Storage
          </div>
          
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 8 }}>
              <span style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 500 }}>{fmt(stats.storageUsed)} used</span>
              <span style={{ fontSize: 12, color: "var(--text-secondary)", fontWeight: 600 }}>{fmt(storageLimit)}</span>
            </div>
            <div style={{ width: "100%", height: 6, background: "var(--border)", borderRadius: 99 }}>
              <div style={{ width: `${Math.max(2, storagePercent)}%`, height: "100%", background: "linear-gradient(90deg, #3b82f6, #60a5fa)", borderRadius: 99, boxShadow: "0 0 10px rgba(59,130,246,0.5)" }} />
            </div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8, fontWeight: 500 }}>Free Workspace</div>
          </div>

          <button type="button" onClick={() => setAppPage("billing")} style={{ width: "100%", padding: "12px", background: "rgba(59,130,246,0.1)", border: "1px solid rgba(59,130,246,0.3)", borderRadius: 12, color: "#60a5fa", fontSize: 13, fontWeight: 600, cursor: "pointer", display: "flex", flexDirection: "column", gap: 4, transition: "all 0.2s" }} onMouseEnter={e => e.currentTarget.style.background = "rgba(59,130,246,0.15)"} onMouseLeave={e => e.currentTarget.style.background = "rgba(59,130,246,0.1)"}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
              <span>View paid plans</span>
              <ShieldCheck size={14} />
            </div>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div
        className="main-content"
        onDragOver={(event) => {
          if (!appPage && activeView === "drive" && event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
        }}
        onDrop={!appPage && activeView === "drive" ? onDrop : undefined}
        style={{ marginLeft: isMobile ? 0 : 280, padding: "20px 32px", minHeight: "100vh" }}>
        <AppPages
          appPage={appPage}
          setAppPage={setAppPage}
          api={api}
          token={token}
          notify={notify}
          theme={theme}
          setTheme={setTheme}
        />
        {!appPage && activeView === "recent" && (
          <Suspense fallback={<PageLoader />}>
            <FileListPage title="Recent files" files={recentFiles} emptyMessage="No recent files yet." onBack={() => setActiveView("drive")} onOpen={setPreview} />
          </Suspense>
        )}
        {!appPage && activeView === "starred" && (
          <Suspense fallback={<PageLoader />}>
            <FileListPage title="Starred" files={starredFiles} emptyMessage="Star files to see them here." onBack={() => setActiveView("drive")} onOpen={setPreview} />
          </Suspense>
        )}
        {!appPage && activeView === "shared" && (
          sharedError ? (
            <div role="alert">
              <p>Shared files could not be loaded.</p>
              <button type="button" className="btn-secondary" onClick={loadSharedFiles}>Try again</button>
            </div>
          ) : sharedFiles === null ? <PageLoader /> : (
            <Suspense fallback={<PageLoader />}>
              <FileListPage
                title="Shared with me"
                files={sharedFiles}
                emptyMessage="Files shared with your CloudVault account will appear here."
                onBack={() => setActiveView("drive")}
                onOpen={(file) => setScreen(`share/${file.shareToken}`)}
              />
            </Suspense>
          )
        )}
        {!appPage && activeView === "activity" && (
          <Suspense fallback={<PageLoader />}>
            <ActivityPage api={api} onBack={() => setActiveView("drive")} />
          </Suspense>
        )}
        {!appPage && activeView === "trash" && (
          <TrashView
            trashedFiles={trashedFiles}
            trashedFolders={trashedFolders}
            loading={loading}
            onRestoreFile={restoreTrashFile}
            onRestoreFolder={restoreTrashFolder}
            onPermanentDelete={permanentDelete}
            onEmptyTrash={emptyTrash}
            onBack={() => setActiveView("drive")}
          />
        )}
        {!appPage && activeView === "dashboard" && (
          <StorageDashboard stats={stats} usage={usageDetail} onBack={() => setActiveView("drive")} />
        )}
        {!appPage && activeView === "admin" && (
          <AdminPanel users={adminUsers} systemHealth={systemHealth} loading={loading} onBack={() => setActiveView("drive")} />
        )}
        {!appPage && activeView === "drive" && (
        <>
        <DriveHero stats={stats} storagePercent={storagePercent} />

        <div className="drive-toolbar">
          <div className="mega-search-bar drive-search" style={{ position: "relative", flex: 1, minWidth: 0 }}>
            <span className="search-icon" aria-hidden="true" style={{ position: "absolute", left: 16, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", pointerEvents: "none" }}><Search size={17} /></span>
            <input
              className="input-field search-input-animated"
              aria-label="Search drive"
              placeholder="Search drive" value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ width: "100%", padding: "12px 60px 12px 44px", borderRadius: 999, background: "var(--bg-card)", border: "1px solid var(--border)", transition: "border-color .2s ease, box-shadow .2s ease" }}
            />
            <div style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", background: "var(--surface-raised)", padding: "2px 6px", borderRadius: 6, fontSize: 11, fontWeight: 700, color: "var(--text-muted)", pointerEvents: "none", border: "1px solid var(--border)" }}>
              ⌘K
            </div>
          </div>
          <div className="drive-toolbar-row">
          <button
            type="button"
            className="icon-btn"
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>

          <div className="view-toggle">
            <button type="button" onClick={() => setViewMode("list")} className={`view-toggle-btn${viewMode === "list" ? " active" : ""}`} aria-label="List view" aria-pressed={viewMode === "list"}><List size={17} /></button>
            <button type="button" onClick={() => setViewMode("grid")} className={`view-toggle-btn${viewMode === "grid" ? " active" : ""}`} aria-label="Grid view" aria-pressed={viewMode === "grid"}><LayoutGrid size={17} /></button>
          </div>

          {activeView === "drive" && (
          <div className="drive-actions" style={{ marginLeft: "auto" }}>
            <button type="button" onClick={() => setShowNewFolder(v => !v)} className="btn-secondary mega-folder-btn">New folder</button>
            <button type="button" onClick={() => fileInput.current?.click()} className="btn-primary mega-upload-btn"><Upload size={16} /> Upload</button>
            <button type="button" onClick={() => folderInput.current?.click()} className="btn-secondary">Folder</button>
            <input ref={fileInput} type="file" multiple hidden onChange={e => { uploadFiles(e.target.files); e.target.value = ""; }} />
            <input ref={folderInput} type="file" multiple webkitdirectory="" hidden onChange={e => { uploadFiles(e.target.files, true); e.target.value = ""; }} />
          </div>
          )}
          </div>
        </div>

        {activeView === "drive" && (
        <div className="filter-chips">
          {FILE_FILTERS.map(f => (
            <button key={f.key} type="button" onClick={() => setFileFilter(f.key)} className={`filter-chip${fileFilter === f.key ? " active" : ""}`}>
              <f.icon size={14} aria-hidden="true" /> {f.label}
            </button>
          ))}
          <details className="drive-sort">
            <summary>Sort &amp; tags</summary>
        <div className="drive-sortbar">
          <CustomSelect value={sortBy} onChange={setSortBy} options={[
            { value: "createdAt", label: "Date" },
            { value: "name", label: "Name" },
            { value: "size", label: "Size" },
            { value: "updatedAt", label: "Modified" },
          ]} />
          <CustomSelect value={sortOrder} onChange={setSortOrder} options={[
            { value: "desc", label: "Descending" },
            { value: "asc", label: "Ascending" },
          ]} />
          {allTags.length > 0 && (
            <CustomSelect value={tagFilter} onChange={setTagFilter} options={[
              { value: "", label: "All tags" },
              ...allTags.map(t => ({ value: t, label: t })),
            ]} style={{ gridColumn: isSmall ? "1 / -1" : undefined }} />
          )}
        </div>
          </details>
        </div>
        )}

        {activeView === "drive" && showNewFolder && (
          <div className="new-folder-row" style={{ display: "flex", gap: 10, marginBottom: 20, animation: "fadeIn .2s ease" }}>
            <input
              className="input-field"
              placeholder="Folder name…" value={newFolderName}
              onChange={e => setNewFolderName(e.target.value)}
              onKeyDown={e => e.key === "Enter" && createFolder()}
              style={{ width: 260 }}
              autoFocus
            />
            <button type="button" onClick={createFolder} className="btn-primary">Create</button>
            <button type="button" onClick={() => setShowNewFolder(false)} className="btn-secondary">Cancel</button>
          </div>
        )}

        <div className="breadcrumb-row" style={{ alignItems: "center", gap: 8, marginBottom: 20, fontSize: 14, color: "var(--text-muted)" }}>
          <button type="button" onClick={() => navToIndex(-1)} className="breadcrumb-link" style={{
            color: currentFolder ? "var(--text-secondary)" : "var(--accent)",
          }}>Home</button>
          {folderPath.map((f, i) => (
            <span key={f.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ color: "var(--text-muted)" }}>›</span>
              <button type="button" onClick={() => navToIndex(i)} className="breadcrumb-link" style={{
                color: i === folderPath.length - 1 ? "var(--accent)" : "var(--text-secondary)"
              }}>{f.name}</button>
            </span>
          ))}
        </div>

        {/* Upload progress */}
        {uploading && (
          <div style={{
            marginBottom: 18, background: "var(--bg-card)", borderRadius: "var(--radius)",
            padding: "16px 20px", border: "1.5px solid rgba(240,22,58,.24)", animation: "fadeIn .2s ease"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-secondary)", marginBottom: 10 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}><Spinner size={14} /> Uploading…</span>
              <span style={{ fontWeight: 700, color: "var(--accent)" }}>{uploadProgress}%</span>
            </div>
            <ProgressBar value={uploadProgress} />
          </div>
        )}

        {downloadProgress && (
          <div style={{
            marginBottom: 18, background: "var(--bg-card)", borderRadius: "var(--radius)",
            padding: "16px 20px", border: "1.5px solid rgba(64,144,255,.3)", animation: "fadeIn .2s ease"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-secondary)", marginBottom: 10 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}><Spinner size={14} color="var(--accent-blue)" /> Downloading {downloadProgress.name}…</span>
              <span style={{ fontWeight: 700, color: "var(--accent-blue)" }}>{downloadProgress.percent}%</span>
            </div>
            <ProgressBar value={downloadProgress.percent} />
          </div>
        )}

        {(dragging || (!loading && !files.length && !folders.length && !search && !tagFilter)) && (
          <div className={`drop-zone${dragging ? " drag-over" : ""}`}>
            <Upload size={22} />
            <span>{dragging ? "Drop files to upload" : "Drag and drop files here"}</span>
          </div>
        )}

        {/* Folders */}
        {folders.length > 0 && (
          <div style={{ marginBottom: 28 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", letterSpacing: "1.5px", marginBottom: 12 }}>FOLDERS</div>
            <div className="folder-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 10 }}>
              {folders.map(f => (
                <FolderCard key={f.id} folder={f} onOpen={openFolder} onDelete={requestDeleteFolder} />
              ))}
            </div>
          </div>
        )}

        {/* Files */}
        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", letterSpacing: "1.5px" }}>
              FILES {filteredFiles.length > 0 && <span style={{ color: "var(--text-muted)", fontWeight: 500 }}>({filteredFiles.length})</span>}
            </div>
          </div>
          {loading ? (
            <FileListSkeleton count={6} grid={viewMode === "grid"} />
          ) : filteredFiles.length === 0 ? (
              <div className="glass-card empty-state" style={{
                textAlign: "center", padding: "64px 32px", borderRadius: "16px", background: "var(--bg-card)",
                border: "1px dashed var(--border)", animation: "fadeIn .3s ease", marginBottom: 40
              }}>
                <div style={{ fontWeight: 800, fontSize: 22, marginBottom: 12, color: "var(--text)" }}>
                  {fileFilter !== "all" ? "No matching files" : "No files in My Drive yet"}
                </div>
                <div style={{ fontSize: 15, color: "var(--text-muted)", marginBottom: 32, maxWidth: 420, margin: "0 auto 32px" }}>
                  {fileFilter !== "all" ? "Try a different filter or upload new files." : "Upload your first file or create a folder to get started"}
                </div>
                {fileFilter === "all" && (
                  <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap", marginBottom: 48 }}>
                    <button type="button" onClick={() => fileInput.current?.click()} style={{ background: "#3b82f6", color: "var(--text)", border: "none", borderRadius: 8, padding: "12px 24px", fontWeight: 600, cursor: "pointer", fontSize: 14 }}>Upload a file</button>
                    <button type="button" onClick={() => setShowNewFolder(true)} style={{ background: "var(--bg-card)", border: "1px solid var(--border)", color: "var(--text)", borderRadius: 8, padding: "12px 24px", fontWeight: 600, cursor: "pointer", fontSize: 14 }}>Upload Folder</button>
                  </div>
                )}
                
              </div>
            ) : (
            <>
            <div className={`file-grid${viewMode === "grid" ? " grid-view" : ""}`} style={{
              display: viewMode === "grid" ? "grid" : "flex",
              gridTemplateColumns: viewMode === "grid" ? "repeat(auto-fill, minmax(250px, 1fr))" : undefined,
              flexDirection: viewMode === "list" ? "column" : undefined,
              gap: viewMode === "grid" ? 12 : 8,
            }}>
              {filteredFiles.map(f => (
                <FileCard key={f.id} file={f} token={token}
                  onDelete={requestDeleteFile}
                  onStar={handleToggleStar}
                  onShare={(file) => setSharingFile(file)}
                  onPreview={setPreview}
                  onRename={setRenaming}
                  onDownload={handleDownload}
                  onMove={(file) => setMoveCopy({ file, mode: "move" })}
                  onCopy={(file) => setMoveCopy({ file, mode: "copy" })}
                  onTags={setTagsEditor}
                  onEdit={setEditingImage}
                  onPrint={async (file) => {
                    try {
                      const res = await api('/print/from-drive', { method: 'POST', body: JSON.stringify({ fileId: file.id }) });
                      setPrintCode({ ...res, fileName: file.name });
                    } catch (err) {
                      notify(err.message || 'Failed to send to print', 'error');
                    }
                  }}
                  onAnnotate={(file) => {
                    setPreview(file);
                    // The comments panel will auto-show via PreviewModal
                  }}
                />
              ))}
            </div>
            {hasMoreFiles && (
              <button type="button" onClick={() => refresh(filePage + 1, true)} className="load-more-btn">
                Load more files
              </button>
            )}
            </>
          )}
        </div>
        </>
        )}
      </div>

      {/* Modals */}
      {preview && <PreviewModal file={preview} token={token} onClose={() => setPreview(null)} />}
      {moveCopy && (
        <MoveCopyDialog
          file={moveCopy.file}
          mode={moveCopy.mode}
          folders={buildFolderTree(allFoldersFlat)}
          currentFolderId={currentFolder}
          onCancel={() => setMoveCopy(null)}
          onConfirm={(opts) => moveCopy.mode === "move" ? moveFile(moveCopy.file, opts) : copyFile(moveCopy.file, opts)}
        />
      )}
      {tagsEditor && (
        <TagsDialog
          file={tagsEditor}
          allTags={allTags}
          onCancel={() => setTagsEditor(null)}
          onSave={(tags) => saveTags(tagsEditor, tags)}
        />
      )}
      {sharingFile && (
        <ShareModal
          file={sharingFile}
          onCancel={() => setSharingFile(null)}
          onShare={(payload) => handleShare(sharingFile, payload)}
          api={api}
          notify={notify}
        />
      )}
      {editingImage && (
        <Suspense fallback={<PageLoader />}>
        <ImageEditorModal
          file={editingImage}
          token={token}
          onClose={() => setEditingImage(null)}
          onUploadComplete={() => refresh(1, false)}
        />
        </Suspense>
      )}
      {printCode && (
        <PrintCodeModal
          code={printCode.code}
          expiresAt={printCode.expiresAt}
          fileName={printCode.fileName}
          onDelete={async () => {
            try {
              await api(`/print/${printCode.code}`, {
                method: "DELETE",
                body: JSON.stringify({ deleteToken: printCode.deleteToken }),
              });
              setPrintCode(null);
              notify("Print job deleted", "success");
            } catch (error) {
              notify(error.message, "error");
            }
          }}
          onClose={() => setPrintCode(null)}
        />
      )}
      {confirm && <ConfirmDialog title={confirm.title} message={confirm.message} danger={confirm.danger} onConfirm={confirm.onConfirm} onCancel={() => setConfirm(null)} />}
      {renaming && <RenameDialog file={renaming} onRename={(name) => renameFile(renaming, name)} onCancel={() => setRenaming(null)} />}
      <DownloadManager jobs={downloadJobs} history={downloadHistory} />
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
    </AccountChrome>
    </AccountProvider>
  );
}

function AppPages({ appPage, setAppPage, api, notify, theme, setTheme }) {
  const { account, refreshAll } = useAccount();
  if (!appPage) return null;

  const back = () => setAppPage(null);

  if (appPage === "profile") {
    return (
      <Suspense fallback={<PageLoader />}>
        <ProfilePage account={account} onBack={back} />
      </Suspense>
    );
  }
  if (appPage === "settings") {
    return (
      <Suspense fallback={<PageLoader />}>
        <SettingsPage
          account={account}
          api={api}
          onBack={back}
          onUpdated={() => refreshAll()}
          notify={notify}
          theme={theme}
          onThemeChange={setTheme}
        />
      </Suspense>
    );
  }
  if (appPage === "security") {
    return (
      <Suspense fallback={<PageLoader />}>
        <SecurityPage api={api} onBack={back} notify={notify} />
      </Suspense>
    );
  }
  if (appPage === "billing") {
    return (
      <Suspense fallback={<PageLoader />}>
        <BillingPage
          account={account}
          api={api}
          onBack={back}
          notify={notify}
          onUpdated={() => refreshAll()}
        />
      </Suspense>
    );
  }
  if (appPage === "help") {
    return (
      <Suspense fallback={<PageLoader />}>
        <HelpPage onBack={back} />
      </Suspense>
    );
  }
  return null;
}

// ── Folder Card ───────────────────────────────────────────────────────────────
function FolderCard({ folder, onOpen, onDelete }) {
  const [hovered, setHovered] = useState(false);
  return (
    <div
      className="folder-card"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={() => onOpen(folder)}
    >
      <span style={{ fontSize: 24 }}>📁</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: "var(--text)" }}>{folder.name}</div>
      </div>
      <button onClick={e => { e.stopPropagation(); onDelete(folder); }} style={{
        background: "none", border: "none", color: "rgba(255,100,100,.3)",
        cursor: "pointer", fontSize: 14, padding: 4, borderRadius: 6,
        opacity: hovered ? 1 : 0, transition: "opacity .15s"
      }}>🗑</button>
    </div>
  );
}
