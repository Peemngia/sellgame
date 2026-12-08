"use strict";
try { require("dotenv").config(); } catch { loadDotEnv(); }
function loadDotEnv() {
  // Minimal .env loader so the project has zero npm dependencies.
  try {
    const txt = require("fs").readFileSync(require("path").join(__dirname, ".env"), "utf8");
    for (const line of txt.split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {}
}

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 5)) {
  console.error(`\n❌ ต้องใช้ Node.js 22.5 ขึ้นไป (เครื่องคุณคือ ${process.versions.node})\n   ดาวน์โหลด: https://nodejs.org\n`);
  process.exit(1);
}

const dbm = require("./lib/db");
dbm.init();
const { q, getSite } = dbm;
const A = require("./lib/auth");
const { dispatch } = require("./lib/router");
const { HttpError, clientIp, rateLimit } = require("./lib/util");
const { UP } = require("./lib/uploads");
const S = require("./lib/services");
require("./routes/shop");
require("./routes/admin");
require("./routes/ai");

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.join(__dirname, "public");
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json",
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function secHeaders(res) {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (process.env.FORCE_HTTPS === "1") res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
}

function serveFile(req, res, full, immutable = false) {
  let st;
  try { st = fs.statSync(full); } catch { return false; }
  if (!st.isFile()) return false;
  const ext = path.extname(full).toLowerCase();
  const etag = `W/"${st.size}-${Math.floor(st.mtimeMs)}"`;
  const headers = { "Content-Type": MIME[ext] || "application/octet-stream", ETag: etag, "Cache-Control": immutable ? "public, max-age=604800" : "no-cache" };
  if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers); res.end(); return true; }
  res.writeHead(200, { ...headers, "Content-Length": st.size });
  if (req.method === "HEAD") return res.end(), true;
  fs.createReadStream(full).pipe(res);
  return true;
}

function safeJoin(base, rel) {
  const full = path.normalize(path.join(base, rel));
  return full.startsWith(base + path.sep) || full === base ? full : null;
}

const server = http.createServer(async (req, res) => {
  secHeaders(res);
  let url;
  try { url = new URL(req.url, "http://x"); } catch { res.writeHead(400); return res.end(); }
  const p = decodeURIComponent(url.pathname.replace(/\0/g, ""));

  if (p.startsWith("/api/")) {
    try {
      // CSRF-ish guard: state-changing requests must be same-origin when an Origin header is present
      if (req.method !== "GET" && req.headers.origin) {
        const o = new URL(req.headers.origin);
        if (o.host !== req.headers.host && !(process.env.CORS_ORIGINS || "").split(",").includes(req.headers.origin)) throw new HttpError(403, "Origin not allowed");
      }
      rateLimit("api:" + clientIp(req), 600, 60e3);
      const out = await dispatch(req, res, url);
      if (out && out.__handled) return;
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(out === undefined ? { ok: true } : out));
    } catch (e) {
      if (res.headersSent) return res.end();
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error("[500]", req.method, p, e);
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: status === 500 ? "เกิดข้อผิดพลาดภายในระบบ" : e.message, ...(e.extra || {}) }));
    }
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }

  if (p.startsWith("/uploads/")) {
    const full = safeJoin(UP, p.slice(9));
    if (full && serveFile(req, res, full, true)) return;
    res.writeHead(404); return res.end("Not found");
  }

  const rel = p === "/" ? "index.html" : p.slice(1);
  const full = safeJoin(PUBLIC, rel);
  if (full && serveFile(req, res, full, /^(assets)\//.test(rel))) return;
  if (path.extname(p)) { res.writeHead(404); return res.end("Not found"); }
  // SPA fallback
  serveFile(req, res, path.join(PUBLIC, "index.html"));
});

// ---------- first-run admin ----------
function ensureAdmin() {
  if (q.get("SELECT COUNT(*) c FROM users WHERE role='admin'").c > 0) return;
  const username = process.env.ADMIN_USERNAME || "admin";
  let password = process.env.ADMIN_PASSWORD;
  let generated = false;
  if (!password || password.length < 8) { password = crypto.randomBytes(9).toString("base64url"); generated = true; }
  const existing = q.get("SELECT id FROM users WHERE username=?", username);
  if (existing) q.run("UPDATE users SET role='admin', password_hash=? WHERE id=?", A.hashPassword(password), existing.id);
  else q.run("INSERT INTO users(username,password_hash,role,referral_code,must_change_pw) VALUES(?,?,?,?,?)", username, A.hashPassword(password), "admin", S.genReferralCode(), generated ? 1 : 0);
  console.log("\n==============================================================");
  console.log("  สร้างบัญชีผู้ดูแลระบบ (Admin) ครั้งแรกแล้ว");
  console.log(`  ชื่อผู้ใช้ : ${username}`);
  console.log(`  รหัสผ่าน   : ${password}${generated ? "   <-- จดไว้ แล้วเปลี่ยนหลังเข้าสู่ระบบ" : ""}`);
  console.log("==============================================================\n");
}

// ---------- daily summary + housekeeping ----------
function scheduleJobs() {
  const bk = () => require("./routes/admin").makeBackup().catch((e) => console.error("backup failed", e.message));
  setTimeout(bk, 60e3).unref(); setInterval(bk, 24 * 3600e3).unref();
  setInterval(() => { try { require("./lib/services").expireAutoTopups(); } catch {} }, 10 * 60e3).unref();
  let lastSummary = new Date().toISOString().slice(0, 10);
  setInterval(() => {
    const d = new Date().toISOString().slice(0, 10);
    if (d === lastSummary) return;
    lastSummary = d;
    try {
      const y = q.get("SELECT COUNT(*) n, COALESCE(SUM(total-refunded),0) s FROM orders WHERE date(created_at)=date('now','-1 day')");
      const t = q.get("SELECT COALESCE(SUM(amount),0) s FROM topups WHERE status='approved' AND date(created_at)=date('now','-1 day')");
      const pending = q.get("SELECT COUNT(*) c FROM topups WHERE status='pending'").c;
      require("./lib/events").alertAdmin("dailySummary", "📊 สรุปยอดเมื่อวาน", [`ออเดอร์ ${y.n} รายการ ยอดขาย ฿${y.s}`, `เติมเงิน ฿${t.s}`, `รอตรวจสอบเติมเงิน ${pending} รายการ`]);
    } catch (e) { console.error("daily summary failed", e.message); }
    q.run("DELETE FROM security_logs WHERE created_at < datetime('now','-90 days')");
    q.run("DELETE FROM bank_events WHERE created_at < datetime('now','-90 days')");
    q.run("DELETE FROM webhook_logs WHERE created_at < datetime('now','-30 days')");
    q.run("DELETE FROM notifications WHERE read=1 AND created_at < datetime('now','-60 days')");
  }, 60e3).unref();
}

if (require.main === module) {
  ensureAdmin();
  scheduleJobs();
  server.listen(PORT, "0.0.0.0", () => console.log(`✅ GAMEHUB พร้อมใช้งานที่ http://localhost:${PORT}`));
  const shutdown = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on("SIGINT", shutdown); process.on("SIGTERM", shutdown);
}
module.exports = { server, ensureAdmin };
