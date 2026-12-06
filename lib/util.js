"use strict";
const crypto = require("crypto");

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const bad = (m, extra) => new HttpError(400, m, extra);
const unauthorized = (m = "กรุณาเข้าสู่ระบบ") => new HttpError(401, m);
const forbidden = (m = "ไม่มีสิทธิ์ใช้งานส่วนนี้") => new HttpError(403, m);
const notFound = (m = "ไม่พบข้อมูล") => new HttpError(404, m);

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const int = (v, d = 0, min = -Infinity, max = Infinity) => {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return d;
  return Math.min(max, Math.max(min, n));
};
const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const str = (v, max = 500) => String(v == null ? "" : v).trim().slice(0, max);
const bool = (v) => v === true || v === 1 || v === "1" || v === "true";
const nowISO = () => new Date().toISOString();
const sqlNow = () => new Date().toISOString().replace("T", " ").slice(0, 19); // UTC sqlite style
const randCode = (prefix, len = 8) =>
  prefix + "-" + crypto.randomBytes(8).toString("hex").toUpperCase().slice(0, len);
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const maskName = (n) => {
  n = String(n || "");
  if (n.length <= 2) return n[0] + "*";
  return n.slice(0, 2) + "*".repeat(Math.min(4, n.length - 2));
};

// ---------- tiny in-memory rate limiter (sliding window) ----------
const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now - b.start > windowMs) b = { start: now, n: 0 };
  b.n++;
  buckets.set(key, b);
  if (b.n > max) {
    const wait = Math.ceil((b.start + windowMs - now) / 1000);
    throw new HttpError(429, `ทำรายการถี่เกินไป กรุณารอ ${wait} วินาที`);
  }
}
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now - b.start > 3600e3) buckets.delete(k);
}, 600e3).unref();

// ---------- body parsing ----------
function readBody(req, limit = 12 * 1024 * 1024, lenient = false) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, "ข้อมูลที่ส่งมามีขนาดใหญ่เกินไป"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      const raw = Buffer.concat(chunks).toString("utf8");
      try {
        resolve(JSON.parse(raw));
      } catch {
        if (!lenient) return reject(bad("รูปแบบข้อมูล JSON ไม่ถูกต้อง"));
        // tolerant mode (SMS-forwarder apps): form-encoded or plain text
        if (/^[\w.%+-]+=/.test(raw)) { try { return resolve(Object.fromEntries(new URLSearchParams(raw))); } catch {} }
        resolve({ text: raw });
      }
    });
    req.on("error", reject);
  });
}

function csvEscape(v) {
  v = v == null ? "" : String(v);
  // neutralise spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
  return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}
const toCSV = (rows, cols) =>
  "﻿" + [cols.join(","), ...rows.map((r) => cols.map((c) => csvEscape(r[c])).join(","))].join("\r\n");

function clientIp(req) {
  const xf = req.headers["x-forwarded-for"];
  if (xf && process.env.TRUST_PROXY !== "0") return String(xf).split(",")[0].trim();
  return req.socket.remoteAddress || "unknown";
}

module.exports = {
  HttpError, bad, unauthorized, forbidden, notFound,
  round2, int, num, str, bool, nowISO, sqlNow, randCode, sha256, maskName,
  rateLimit, readBody, toCSV, clientIp,
};
