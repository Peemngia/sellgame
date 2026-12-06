"use strict";
const { q } = require("./db");
const { verifyJWT } = require("./auth");
const { HttpError, unauthorized, forbidden, readBody, clientIp } = require("./util");

const routes = [];
function add(method, pattern, opts, handler) {
  if (typeof opts === "function") { handler = opts; opts = {}; }
  const keys = [];
  const re = new RegExp("^" + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "/?$");
  routes.push({ method, re, keys, opts, handler });
}
const api = {
  get: (p, o, h) => add("GET", p, o, h),
  post: (p, o, h) => add("POST", p, o, h),
  put: (p, o, h) => add("PUT", p, o, h),
  del: (p, o, h) => add("DELETE", p, o, h),
};

function authenticate(req, tokenOverride) {
  const h = req.headers.authorization || "";
  const token = tokenOverride || (h.startsWith("Bearer ") ? h.slice(7) : null);
  if (!token) return null;
  const p = verifyJWT(token);
  if (!p || p.stage) return null; // "stage" tokens (2FA pending) are not sessions
  const u = q.get("SELECT * FROM users WHERE id=?", p.id);
  if (!u || u.banned || u.token_ver !== p.v) return null;
  return u;
}

async function dispatch(req, res, url) {
  const pathname = url.pathname;
  let match = null, methodMismatch = false;
  for (const r of routes) {
    const m = r.re.exec(pathname);
    if (!m) continue;
    if (r.method !== req.method) { methodMismatch = true; continue; }
    match = { r, m };
    break;
  }
  if (!match) throw new HttpError(methodMismatch ? 405 : 404, methodMismatch ? "Method not allowed" : "ไม่พบเส้นทางที่ร้องขอ");
  const { r, m } = match;
  const params = {};
  r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
  const ctx = { req, res, params, query: Object.fromEntries(url.searchParams), ip: clientIp(req), user: null, body: {} };
  const need = r.opts.auth; // undefined | "user" | "staff" | "admin"
  if (need || r.opts.optionalAuth) {
    const u = authenticate(req);
    if (need && !u) throw unauthorized();
    ctx.user = u;
    if (need === "staff" && u.role !== "staff" && u.role !== "admin") throw forbidden();
    if (need === "admin" && u.role !== "admin") throw forbidden("เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น");
  }
  if (req.method !== "GET" && req.method !== "DELETE") ctx.body = await readBody(req, r.opts.limit, !!r.opts.lenient);
  return r.handler(ctx);
}

module.exports = { api, dispatch, authenticate };
