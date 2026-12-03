import { matchPath, useLocation, useNavigate } from "react-router-dom";

const MARKETING_PAGES = new Set(["about", "contact", "privacy", "terms", "security", "status"]);
const ACCOUNT_PAGES = new Set(["profile", "settings", "security", "billing", "help"]);
const DRIVE_VIEWS = new Set(["recent", "starred", "shared", "activity", "trash", "dashboard", "admin"]);

export default function useCloudVaultRoutes(token) {
  const location = useLocation();
  const navigate = useNavigate();
  const pathname = location.pathname.replace(/\/+$/, "") || "/";
  const query = new URLSearchParams(location.search);
  const shareToken = matchPath("/share/:token", pathname)?.params.token;
  const section = matchPath("/drive/:section", pathname)?.params.section;
  const page = pathname.slice(1);
  const appPage = ACCOUNT_PAGES.has(section) ? section : page === "billing" ? page : null;
  const activeView = DRIVE_VIEWS.has(section) ? section : "drive";
  let screen = token ? "app" : "landing";
  if (shareToken) screen = "shared-link";
  else if (["verify-email", "reset-password"].includes(page)) screen = page;
  else if (!token && ["login", "register"].includes(page)) screen = "auth";
  else if (!token && MARKETING_PAGES.has(page)) screen = page;

  function setScreen(nextScreen, options) {
    const paths = { app: "/drive", landing: "/", auth: "/login" };
    navigate(paths[nextScreen] || `/${nextScreen}`, options);
  }

  function setActiveView(view) {
    navigate(view === "drive" ? "/drive" : `/drive/${view}`);
  }

  return {
    screen,
    setScreen,
    activeView,
    setActiveView,
    appPage,
    setAppPage: (nextPage) => setActiveView(nextPage || "drive"),
    authMode: page === "register" ? "register" : "login",
    verifyEmailToken: screen === "verify-email" ? query.get("token") : null,
    resetPasswordToken: screen === "reset-password" ? query.get("token") : null,
    shareToken,
  };
}
