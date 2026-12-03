import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";

process.env.VITE_API_URL = "/api/v1";
process.env.VITE_TURNSTILE_SITE_KEY = "";
process.env.VITE_USE_FIREBASE_AUTH = "false";

const demoEmail = "demo@example.com";
const demoPassword = "cloudvault-demo";
const accessToken = randomUUID();
const storageQuota = 5 * 1024 ** 3;
const user = {
  id: "demo",
  fullName: "Demo User",
  email: demoEmail,
  role: "user",
  isVerified: true,
  plan: "free",
  storageQuota,
};

async function samplePdf(title) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText(title, { x: 56, y: 750, size: 24, font });
  page.drawText("Sample document for the local CloudVault demo.", { x: 56, y: 714, size: 12, font });
  return pdf.save();
}

const samples = await Promise.all([
  ["Project brief.pdf", "application/pdf", samplePdf("Project brief")],
  ["Workshop notes.txt", "text/plain", "Workshop notes\n\nReview the project brief and share comments."],
  ["Meeting agenda.pdf", "application/pdf", samplePdf("Meeting agenda")],
  ["Reading list.txt", "text/plain", "Reading list\n\nProject brief\nMeeting agenda"],
].map(async ([name, mimeType, content], index) => {
  const bytes = Buffer.from(await content);
  const file = {
    id: String(index + 1), userId: user.id, name, mimeType, size: bytes.length,
    createdAt: "2026-12-02T10:00:00Z", tags: [],
  };
  return { file, bytes };
}));
const files = samples.map(({ file }) => file);
const storageUsed = files.reduce((total, file) => total + file.size, 0);

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function ok(res, data) {
  json(res, 200, { success: true, data });
}

async function handleDemoRequest(req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  const path = url.pathname.slice("/api/v1".length);

  if (path === "/auth/login" && req.method === "POST") {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4096) return json(res, 413, { success: false, message: "Request too large." });
    }
    const credentials = JSON.parse(body);
    if (credentials.email === demoEmail && credentials.password === demoPassword) {
      return ok(res, { accessToken, user: { ...user, storageUsed } });
    }
    return json(res, 401, { success: false, message: "Use the local demo credentials from the README." });
  }

  if (req.headers.authorization !== `Bearer ${accessToken}`) {
    return json(res, 401, { success: false, message: "Sign in to the local demo." });
  }
  if (path === "/auth/logout") return ok(res, {});
  if (req.method !== "GET") {
    return json(res, 405, { success: false, message: "The local demo has read-only sample files." });
  }

  if (path === "/files") {
    const search = (url.searchParams.get("search") || "").toLowerCase();
    return ok(res, {
      files: files.filter((file) => file.name.toLowerCase().includes(search)),
      pagination: { page: 1, totalPages: 1 },
    });
  }

  const match = /^\/files\/(\d+)\/(preview|download)$/.exec(path);
  const sample = match && samples.find(({ file }) => file.id === match[1]);
  if (sample) {
    res.writeHead(200, {
      "Content-Type": sample.file.mimeType,
      "Content-Length": sample.bytes.length,
      "Content-Disposition": `${match[2] === "preview" ? "inline" : "attachment"}; filename="${sample.file.name}"`,
      "Cache-Control": "no-store",
    });
    return res.end(sample.bytes);
  }

  const data = {
    "/users/me": { ...user, storageUsed },
    "/account": { ...user, storageUsed },
    "/folders": { folders: [] },
    "/files/tags": { tags: [] },
    "/storage/usage": { fileCount: files.length, folderCount: 0, storageUsed, storageQuota },
    "/shares/received": [],
    "/notifications": { notifications: [], unreadCount: 0 },
    "/dashboard": { recentFiles: files },
    "/trash": { files: [], folders: [] },
  }[path];
  if (data !== undefined) return ok(res, data);
  return json(res, 404, { success: false, message: "This feature is unavailable in the local demo." });
}

const server = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)),
  configFile: false,
  plugins: [
    react(),
    {
      name: "cloudvault-demo",
      configureServer(vite) {
        vite.middlewares.use((req, res, next) => {
          if (!req.url?.startsWith("/api/v1/")) return next();
          handleDemoRequest(req, res).catch(() =>
            json(res, 400, { success: false, message: "Invalid demo request." })
          );
        });
      },
    },
  ],
  server: { host: "127.0.0.1", port: 4180, strictPort: true },
});

await server.listen();
server.printUrls();
console.log(`Local sample account ${demoEmail} / ${demoPassword}`);
