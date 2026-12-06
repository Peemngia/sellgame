"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const { q, tx, db, getSite, saveSite, getSecrets, saveSecrets, audit, FILE } = require("../lib/db");
const { api } = require("../lib/router");
const A = require("../lib/auth");
const S = require("../lib/services");
const ev = require("../lib/events");
const { SLIPS, saveImage } = require("../lib/uploads");
const { bad, notFound, forbidden, int, num, str, bool, round2, toCSV, randCode } = require("../lib/util");

const staff = { auth: "staff" }, admin = { auth: "admin" };
const log = (ctx, action, target, detail) => audit(ctx.user, action, target, typeof detail === "string" ? detail : JSON.stringify(detail || {}), "panel", ctx.ip);

// ---------- dashboard ----------
function dashboard(days) {
  days = int(days, 30, 1, 365);
  const since = `-${days} days`;
  const net = "(o.total - o.refunded)";
  const k = q.get(`SELECT COUNT(*) orders, COALESCE(SUM(${net}),0) revenue FROM orders o WHERE o.created_at >= datetime('now', ?)`, since);
  const profit = q.get(`SELECT COALESCE(SUM(oi.unit_price - oi.cost),0) p FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.refunded=0 AND o.created_at >= datetime('now', ?)`, since).p;
  const daily = q.all(`SELECT date(o.created_at) d, COUNT(*) orders, COALESCE(SUM(${net}),0) revenue FROM orders o WHERE o.created_at >= datetime('now', ?) GROUP BY d ORDER BY d`, since);
  const dailyTop = q.all(`SELECT date(created_at) d, COALESCE(SUM(amount),0) amount FROM topups WHERE status='approved' AND created_at >= datetime('now', ?) GROUP BY d ORDER BY d`, since);
  const map = new Map();
  for (let i = days - 1; i >= 0; i--) { const d = new Date(Date.now() - i * 86400e3).toISOString().slice(0, 10); map.set(d, { d, orders: 0, revenue: 0, topup: 0 }); }
  daily.forEach((r) => map.has(r.d) && Object.assign(map.get(r.d), { orders: r.orders, revenue: r.revenue }));
  dailyTop.forEach((r) => map.has(r.d) && (map.get(r.d).topup = r.amount));
  const prev = q.get(`SELECT COALESCE(SUM(${net}),0) revenue FROM orders o WHERE o.created_at >= datetime('now', ?) AND o.created_at < datetime('now', ?)`, `-${days * 2} days`, since).revenue;
  return {
    days,
    kpi: {
      revenue: round2(k.revenue), orders: k.orders, profit: round2(profit), revenuePrev: round2(prev),
      newUsers: q.get("SELECT COUNT(*) c FROM users WHERE created_at >= datetime('now', ?)", since).c,
      topups: round2(q.get("SELECT COALESCE(SUM(amount),0) s FROM topups WHERE status='approved' AND created_at >= datetime('now', ?)", since).s),
      members: q.get("SELECT COUNT(*) c FROM users").c,
      liabilities: round2(q.get("SELECT COALESCE(SUM(balance),0) s FROM users").s),
      stockValue: round2(q.get("SELECT COALESCE(SUM(p.price),0) s FROM product_stocks s JOIN products p ON p.id=s.product_id WHERE s.status='available'").s),
      avgOrder: k.orders ? round2(k.revenue / k.orders) : 0,
    },
    pending: {
      topups: q.get("SELECT COUNT(*) c FROM topups WHERE status='pending'").c,
      tickets: q.get("SELECT COUNT(*) c FROM tickets WHERE status='open'").c,
      reviews: q.get("SELECT COUNT(*) c FROM reviews WHERE reply='' AND hidden=0").c,
    },
    daily: [...map.values()],
    topProducts: q.all(`SELECT oi.product_name name, COUNT(*) qty, SUM(oi.unit_price) revenue, SUM(oi.unit_price-oi.cost) profit FROM order_items oi JOIN orders o ON o.id=oi.order_id
                        WHERE oi.refunded=0 AND o.created_at >= datetime('now', ?) GROUP BY oi.product_name ORDER BY qty DESC LIMIT 6`, since),
    topCustomers: q.all(`SELECT u.username, COUNT(*) orders, SUM(o.total-o.refunded) spent FROM orders o JOIN users u ON u.id=o.user_id WHERE o.created_at >= datetime('now', ?) GROUP BY u.id ORDER BY spent DESC LIMIT 5`, since),
    channels: q.all("SELECT channel, COUNT(*) n, SUM(amount) amount FROM topups WHERE status='approved' AND created_at >= datetime('now', ?) GROUP BY channel", since),
    lowStock: q.all(`SELECT p.id, p.name, p.low_stock, (SELECT COUNT(*) FROM product_stocks s WHERE s.product_id=p.id AND s.status='available') stock FROM products p WHERE p.active=1
                     AND (SELECT COUNT(*) FROM product_stocks s WHERE s.product_id=p.id AND s.status='available') <= p.low_stock ORDER BY stock LIMIT 10`),
    recent: q.all("SELECT actor_name, action, target, via, created_at FROM audit_logs ORDER BY id DESC LIMIT 8"),
  };
}
api.get("/api/admin/dashboard", staff, ({ query }) => dashboard(query.days));

// ---------- uploads ----------
api.post("/api/admin/upload", { auth: "staff", limit: 9 * 1024 * 1024 }, ({ body }) => ({ url: saveImage(body.image).url }));
api.get("/api/admin/slip/:file", staff, ({ params, res }) => {
  const f = path.basename(params.file);
  const full = path.join(SLIPS, f);
  if (!fs.existsSync(full)) throw notFound();
  const ext = path.extname(f).slice(1);
  res.writeHead(200, { "Content-Type": ext === "jpg" ? "image/jpeg" : "image/" + ext, "Cache-Control": "private, max-age=3600" });
  res.end(fs.readFileSync(full));
  return { __handled: true };
});

// ---------- products ----------
const productFields = (b, cur = {}) => {
  const price = num(b.price, cur.price);
  const o = {
    category_id: b.categoryId !== undefined ? (int(b.categoryId) || null) : (cur.category_id ?? null),
    name: str(b.name ?? cur.name, 160), price,
    sale_price: b.salePrice !== undefined ? (num(b.salePrice) > 0 ? num(b.salePrice) : null) : (cur.sale_price ?? null),
    sale_ends_at: b.saleEndsAt !== undefined ? (b.saleEndsAt ? new Date(b.saleEndsAt).toISOString() : null) : (cur.sale_ends_at ?? null),
    cost: b.cost !== undefined ? Math.max(0, num(b.cost)) : (cur.cost ?? 0),
    image: str(b.image ?? cur.image ?? "", 500), description: str(b.description ?? cur.description ?? "", 2000), details: str(b.details ?? cur.details ?? "", 6000),
    tags: str(Array.isArray(b.tags) ? b.tags.join(",") : (b.tags ?? cur.tags ?? ""), 300),
    featured: b.featured !== undefined ? (bool(b.featured) ? 1 : 0) : (cur.featured ?? 0),
    active: b.active !== undefined ? (bool(b.active) ? 1 : 0) : (cur.active ?? 1),
    low_stock: b.lowStock !== undefined ? int(b.lowStock, 3, 0, 1000) : (cur.low_stock ?? 3),
    max_qty: b.maxQty !== undefined ? int(b.maxQty, 10, 1, 100) : (cur.max_qty ?? 10),
    warranty_hours: b.warrantyHours !== undefined ? int(b.warrantyHours, 24, 0, 24 * 365) : (cur.warranty_hours ?? 24),
  };
  if (!o.name) throw bad("กรุณากรอกชื่อสินค้า");
  if (!(o.price >= 0)) throw bad("ราคาไม่ถูกต้อง");
  if (o.sale_price != null && o.sale_price >= o.price) throw bad("ราคาโปรโมชั่นต้องต่ำกว่าราคาปกติ");
  return o;
};
const adminProduct = (p) => ({
  id: p.id, categoryId: p.category_id, name: p.name, price: p.price, salePrice: p.sale_price, saleEndsAt: p.sale_ends_at, cost: p.cost, image: p.image,
  description: p.description, details: p.details, tags: p.tags, featured: !!p.featured, active: !!p.active, lowStock: p.low_stock, maxQty: p.max_qty,
  warrantyHours: p.warranty_hours, views: p.views, sold: p.sold_count, stock: S.stockCount(p.id), createdAt: p.created_at,
});
api.get("/api/admin/products", staff, ({ query }) => {
  const like = query.q ? `%${str(query.q, 60)}%` : "%";
  return { products: q.all("SELECT * FROM products WHERE name LIKE ? ORDER BY id DESC", like).map(adminProduct) };
});
api.post("/api/admin/products", staff, (ctx) => {
  const o = productFields(ctx.body);
  const id = q.run(`INSERT INTO products(category_id,name,price,sale_price,sale_ends_at,cost,image,description,details,tags,featured,active,low_stock,max_qty,warranty_hours)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, o.category_id, o.name, o.price, o.sale_price, o.sale_ends_at, o.cost, o.image, o.description, o.details, o.tags, o.featured, o.active, o.low_stock, o.max_qty, o.warranty_hours).id;
  let stock = null;
  const lines = Array.isArray(ctx.body.stockLines) ? ctx.body.stockLines : String(ctx.body.stockText || "").split("\n");
  if (lines.some((l) => String(l).trim())) stock = S.addStock(id, lines);
  log(ctx, "product.create", `#${id} ${o.name}`);
  return { id, stock };
});
api.put("/api/admin/products/:id", staff, (ctx) => {
  const cur = q.get("SELECT * FROM products WHERE id=?", int(ctx.params.id));
  if (!cur) throw notFound("ไม่พบสินค้า");
  const o = productFields(ctx.body, cur);
  q.run(`UPDATE products SET category_id=?,name=?,price=?,sale_price=?,sale_ends_at=?,cost=?,image=?,description=?,details=?,tags=?,featured=?,active=?,low_stock=?,max_qty=?,warranty_hours=? WHERE id=?`,
    o.category_id, o.name, o.price, o.sale_price, o.sale_ends_at, o.cost, o.image, o.description, o.details, o.tags, o.featured, o.active, o.low_stock, o.max_qty, o.warranty_hours, cur.id);
  log(ctx, "product.update", `#${cur.id} ${o.name}`, ctx.body);
  return { ok: true };
});
api.del("/api/admin/products/:id", admin, (ctx) => {
  const p = q.get("SELECT * FROM products WHERE id=?", int(ctx.params.id));
  if (!p) throw notFound();
  q.run("DELETE FROM products WHERE id=?", p.id);
  log(ctx, "product.delete", `#${p.id} ${p.name}`);
  return { ok: true };
});
api.post("/api/admin/products/:id/duplicate", staff, (ctx) => {
  const p = q.get("SELECT * FROM products WHERE id=?", int(ctx.params.id));
  if (!p) throw notFound();
  const id = q.run(`INSERT INTO products(category_id,name,price,cost,image,description,details,tags,featured,active,low_stock,max_qty,warranty_hours) VALUES(?,?,?,?,?,?,?,?,?,0,?,?,?)`,
    p.category_id, p.name + " (สำเนา)", p.price, p.cost, p.image, p.description, p.details, p.tags, p.featured, p.low_stock, p.max_qty, p.warranty_hours).id;
  log(ctx, "product.duplicate", `#${p.id} -> #${id}`);
  return { id };
});

// ---------- stock ----------
api.get("/api/admin/products/:id/stock", staff, ({ params, query }) => {
  const st = query.status || "available";
  const rows = q.all("SELECT id,secret_enc,status,sold_at,created_at FROM product_stocks WHERE product_id=? AND status=? ORDER BY id DESC LIMIT 500", int(params.id), st);
  return {
    counts: q.all("SELECT status, COUNT(*) n FROM product_stocks WHERE product_id=? GROUP BY status", int(params.id)),
    items: rows.map((r) => ({ id: r.id, secret: A.decrypt(r.secret_enc), status: r.status, soldAt: r.sold_at, createdAt: r.created_at })),
  };
});
api.post("/api/admin/products/:id/stock", staff, (ctx) => {
  const lines = Array.isArray(ctx.body.lines) ? ctx.body.lines : String(ctx.body.text || "").split("\n");
  if (lines.length > 5000) throw bad("เพิ่มได้ครั้งละไม่เกิน 5,000 รายการ");
  const r = S.addStock(int(ctx.params.id), lines);
  log(ctx, "stock.add", `product #${ctx.params.id}`, r);
  return r;
});
api.del("/api/admin/stock/:id", staff, (ctx) => {
  const r = q.run("DELETE FROM product_stocks WHERE id=? AND status='available'", int(ctx.params.id));
  if (!r.changes) throw bad("ลบได้เฉพาะสต็อกที่ยังไม่ขาย");
  log(ctx, "stock.delete", `#${ctx.params.id}`);
  return { ok: true };
});
api.del("/api/admin/products/:id/stock", admin, (ctx) => {
  const r = q.run("DELETE FROM product_stocks WHERE product_id=? AND status='available'", int(ctx.params.id));
  log(ctx, "stock.clear", `product #${ctx.params.id}`, { removed: r.changes });
  return { removed: r.changes };
});

// ---------- generic content tables ----------
const CONTENT = {
  categories: { table: "categories", fields: { name: "s", description: "s", image: "s", featured: "b", active: "b", sort: "i" }, req: "name" },
  banners: { table: "banners", fields: { title: "s", subtitle: "s", image: "s", link: "s", sort: "i", active: "b" }, req: "title" },
  shortcuts: { table: "shortcuts", fields: { title: "s", description: "s", icon: "s", sort: "i" }, req: "title" },
  faqs: { table: "faqs", fields: { question: "s", answer: "s", sort: "i" }, req: "question" },
  gacha: { table: "gacha_rewards", fields: { label: "s", type: "s", value: "n", chance: "n", active: "b" }, req: "label" },
};
const conv = { s: (v) => str(v, 2000), b: (v) => (bool(v) ? 1 : 0), i: (v) => int(v, 0), n: (v) => num(v, 0) };
for (const [name, cfg] of Object.entries(CONTENT)) {
  const perm = name === "categories" ? staff : admin;
  api.get(`/api/admin/${name}`, perm, () => ({ items: q.all(`SELECT * FROM ${cfg.table} ORDER BY ${cfg.fields.sort ? "sort, " : ""}id`) }));
  api.post(`/api/admin/${name}`, perm, (ctx) => {
    const cols = Object.keys(cfg.fields).filter((k) => ctx.body[k] !== undefined);
    if (!str(ctx.body[cfg.req])) throw bad("กรุณากรอกข้อมูลให้ครบ");
    if (name === "gacha" && !["credit", "points", "coupon", "none"].includes(ctx.body.type)) throw bad("ชนิดรางวัลไม่ถูกต้อง");
    const r = q.run(`INSERT INTO ${cfg.table}(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")})`, ...cols.map((c) => conv[cfg.fields[c]](ctx.body[c])));
    log(ctx, `${name}.create`, `#${r.id}`);
    return { id: r.id };
  });
  api.put(`/api/admin/${name}/:id`, perm, (ctx) => {
    const cols = Object.keys(cfg.fields).filter((k) => ctx.body[k] !== undefined);
    if (!cols.length) return { ok: true };
    const r = q.run(`UPDATE ${cfg.table} SET ${cols.map((c) => c + "=?").join(",")} WHERE id=?`, ...cols.map((c) => conv[cfg.fields[c]](ctx.body[c])), int(ctx.params.id));
    if (!r.changes) throw notFound();
    log(ctx, `${name}.update`, `#${ctx.params.id}`);
    return { ok: true };
  });
  api.del(`/api/admin/${name}/:id`, perm, (ctx) => {
    if (name === "categories") q.run("UPDATE products SET category_id=NULL WHERE category_id=?", int(ctx.params.id));
    q.run(`DELETE FROM ${cfg.table} WHERE id=?`, int(ctx.params.id));
    log(ctx, `${name}.delete`, `#${ctx.params.id}`);
    return { ok: true };
  });
}

// ---------- orders ----------
api.get("/api/admin/orders", staff, ({ query }) => {
  const where = ["1=1"], p = [];
  if (query.q) { where.push("(o.code LIKE ? OR u.username LIKE ?)"); p.push(`%${str(query.q, 40)}%`, `%${str(query.q, 40)}%`); }
  if (query.status) { where.push("o.status=?"); p.push(query.status); }
  if (query.from) { where.push("date(o.created_at)>=?"); p.push(query.from); }
  if (query.to) { where.push("date(o.created_at)<=?"); p.push(query.to); }
  const total = q.get(`SELECT COUNT(*) c FROM orders o JOIN users u ON u.id=o.user_id WHERE ${where.join(" AND ")}`, ...p).c;
  const rows = q.all(`SELECT o.*, u.username, (SELECT GROUP_CONCAT(product_name, ' • ') FROM order_items WHERE order_id=o.id) names
                      FROM orders o JOIN users u ON u.id=o.user_id WHERE ${where.join(" AND ")} ORDER BY o.id DESC LIMIT ? OFFSET ?`, ...p, int(query.limit, 50, 1, 200), int(query.offset, 0, 0));
  return { total, orders: rows.map((o) => ({ id: o.id, code: o.code, username: o.username, total: o.total, refunded: o.refunded, status: o.status, names: o.names, coupon: o.coupon_code, createdAt: o.created_at })) };
});
api.get("/api/admin/orders/:id", staff, ({ params }) => {
  const o = q.get("SELECT o.*, u.username FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=?", int(params.id));
  if (!o) throw notFound();
  const items = q.all(`SELECT oi.*, ps.secret_enc FROM order_items oi LEFT JOIN product_stocks ps ON ps.id=oi.stock_id WHERE oi.order_id=?`, o.id)
    .map((i) => ({ id: i.id, name: i.product_name, price: i.unit_price, cost: i.cost, refunded: !!i.refunded, replaced: !!i.replaced_of, secret: i.secret_enc ? A.decrypt(i.secret_enc) : "" }));
  return { order: o, items };
});
api.post("/api/admin/orders/:id/refund", admin, (ctx) => {
  const r = S.refundOrder(int(ctx.params.id), (ctx.body.itemIds || []).map((x) => int(x)), ctx.user.username, str(ctx.body.reason, 200));
  log(ctx, "order.refund", `#${ctx.params.id}`, { amount: r.amount, reason: ctx.body.reason });
  return { ok: true, amount: r.amount };
});
api.post("/api/admin/order-items/:id/replace", staff, (ctx) => {
  const r = S.replaceItem(int(ctx.params.id), ctx.user.username);
  log(ctx, "order.replace", `item #${ctx.params.id}`);
  return { ok: true, secret: r.secret };
});

// ---------- topups ----------
api.get("/api/admin/topups", staff, ({ query }) => {
  const where = ["1=1"], p = [];
  if (query.status) { where.push("t.status=?"); p.push(query.status); }
  if (query.q) { where.push("(t.code LIKE ? OR u.username LIKE ? OR t.ref LIKE ?)"); const l = `%${str(query.q, 40)}%`; p.push(l, l, l); }
  const rows = q.all(`SELECT t.*, u.username FROM topups t JOIN users u ON u.id=t.user_id WHERE ${where.join(" AND ")} ORDER BY (t.status='pending') DESC, t.id DESC LIMIT ?`, ...p, int(query.limit, 100, 1, 300));
  return { topups: rows.map((t) => ({ id: t.id, code: t.code, username: t.username, channel: t.channel, amount: t.amount, ref: t.ref, slip: t.slip_path, status: t.status, verifiedBy: t.verified_by, note: t.note, risk: t.risk_score, riskNotes: t.risk_notes, createdAt: t.created_at, decidedAt: t.decided_at })) };
});
api.post("/api/admin/topups/:id/approve", staff, (ctx) => {
  const t = S.approveTopup(int(ctx.params.id), ctx.user.username, ctx.body.amount != null && ctx.body.amount !== "" ? num(ctx.body.amount) : null);
  log(ctx, "topup.approve", t.code, { amount: t.amount });
  return { ok: true };
});
api.post("/api/admin/topups/:id/reject", staff, (ctx) => {
  const t = S.rejectTopup(int(ctx.params.id), ctx.user.username, str(ctx.body.reason, 200));
  log(ctx, "topup.reject", t.code, { reason: ctx.body.reason, fake: !!ctx.body.fake });
  if (ctx.body.fake) {
    const u = q.get("SELECT username FROM users WHERE id=?", t.user_id);
    q.run("INSERT INTO security_logs(username,event,ip) VALUES(?,?,?)", u.username, "fake_slip", ctx.ip || "");
    const n = S.strikes(u.username);
    require("../lib/events").alertAdmin("topup", "🚨 สลิปปลอม", [`ผู้ใช้: ${u.username}`, `ครั้งที่ ${n}${n >= 2 ? " — ถูกจำกัดการเติมด้วยสลิปแล้ว" : ""}`], 0xef4444);
  }
  return { ok: true };
});
api.post("/api/admin/users/:id/clear-strikes", admin, (ctx) => {
  const u = q.get("SELECT username FROM users WHERE id=?", int(ctx.params.id)); if (!u) throw notFound();
  q.run("DELETE FROM security_logs WHERE username=? AND event='fake_slip'", u.username); log(ctx, "user.clear_strikes", u.username); return { ok: true };
});
api.post("/api/admin/topups/bulk-approve", admin, (ctx) => {
  const maxRisk = int(ctx.body.maxRisk, 30, 0, 100);
  const rows = q.all("SELECT id FROM topups WHERE status='pending' AND risk_score<=? AND channel<>'truemoney'", maxRisk);
  let ok = 0;
  for (const r of rows) { try { S.approveTopup(r.id, ctx.user.username); ok++; } catch {} }
  log(ctx, "topup.bulk_approve", `${ok}/${rows.length}`, { maxRisk });
  return { approved: ok };
});


// ---------- bank auto-match (own slip-less verification) ----------
api.get("/api/admin/bank-hook", admin, () => {
  const key = getSecrets().bankWebhookKey || "";
  return { key, hasKey: !!key, path: "/api/webhook/bank" };
});
api.post("/api/admin/bank-hook/regenerate", admin, (ctx) => {
  const key = require("crypto").randomBytes(18).toString("base64url");
  saveSecrets({ bankWebhookKey: key });
  log(ctx, "bankhook.regenerate");
  return { key, hasKey: true, path: "/api/webhook/bank" };
});
api.get("/api/admin/bank-events", staff, () => ({
  events: q.all("SELECT e.id,e.text,e.amount,e.status,e.note,e.created_at,t.code topup_code FROM bank_events e LEFT JOIN topups t ON t.id=e.topup_id ORDER BY e.id DESC LIMIT 100"),
}));

// ---------- users ----------
const adminUser = (u) => ({ id: u.id, username: u.username, email: u.email, role: u.role, balance: u.balance, points: u.points, totalSpent: u.total_spent, banned: !!u.banned, note: u.note, tier: S.tierFor(u.total_spent).name, totp: !!u.totp_enabled, lastLoginAt: u.last_login_at, lastIp: u.last_ip, createdAt: u.created_at });
api.get("/api/admin/users", staff, ({ query }) => {
  const like = `%${str(query.q, 40)}%`;
  const sort = { balance: "balance DESC", spent: "total_spent DESC", new: "id DESC", login: "last_login_at DESC" }[query.sort] || "id DESC";
  const rows = q.all(`SELECT * FROM users WHERE username LIKE ? OR email LIKE ? ORDER BY ${sort} LIMIT ?`, like, like, int(query.limit, 100, 1, 500));
  return { total: q.get("SELECT COUNT(*) c FROM users").c, users: rows.map(adminUser) };
});
api.get("/api/admin/users/:id", staff, ({ params }) => {
  const u = q.get("SELECT * FROM users WHERE id=?", int(params.id));
  if (!u) throw notFound();
  return {
    user: adminUser(u),
    orders: q.all("SELECT code,total,refunded,status,created_at FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 20", u.id),
    ledger: q.all("SELECT type,amount,balance_after,ref,note,created_at FROM ledger WHERE user_id=? ORDER BY id DESC LIMIT 30", u.id),
    topups: q.all("SELECT code,channel,amount,status,created_at FROM topups WHERE user_id=? ORDER BY id DESC LIMIT 10", u.id),
    logins: q.all("SELECT event,ip,created_at FROM security_logs WHERE username=? ORDER BY id DESC LIMIT 10", u.username),
    referrals: q.get("SELECT COUNT(*) c FROM users WHERE referred_by=?", u.id).c,
  };
});
api.put("/api/admin/users/:id", admin, (ctx) => {
  const u = q.get("SELECT * FROM users WHERE id=?", int(ctx.params.id));
  if (!u) throw notFound();
  const b = ctx.body;
  if (u.id === ctx.user.id && (b.banned || (b.role && b.role !== "admin"))) throw bad("ไม่สามารถลดสิทธิ์หรือระงับบัญชีของตัวเองได้");
  if (b.role !== undefined) {
    if (!["member", "staff", "admin"].includes(b.role)) throw bad("สิทธิ์ไม่ถูกต้อง");
    q.run("UPDATE users SET role=? WHERE id=?", b.role, u.id);
  }
  if (b.banned !== undefined) q.run("UPDATE users SET banned=?, token_ver=token_ver+1 WHERE id=?", bool(b.banned) ? 1 : 0, u.id);
  if (b.note !== undefined) q.run("UPDATE users SET note=? WHERE id=?", str(b.note, 500), u.id);
  log(ctx, "user.update", u.username, b);
  return { ok: true };
});
api.post("/api/admin/users/:id/balance", admin, (ctx) => {
  const u = q.get("SELECT * FROM users WHERE id=?", int(ctx.params.id));
  if (!u) throw notFound();
  const amount = round2(num(ctx.body.amount));
  if (!amount || Math.abs(amount) > 1e6) throw bad("จำนวนเงินไม่ถูกต้อง");
  const note = str(ctx.body.note, 200) || "แอดมินปรับยอด";
  const bal = tx(() => S.creditWallet(u.id, amount, amount > 0 ? "admin_add" : "admin_deduct", ctx.user.username, note));
  ev.notify(u.id, amount > 0 ? "ได้รับเครดิตจากแอดมิน" : "แอดมินปรับยอดเครดิต", `${amount > 0 ? "+" : ""}${amount} ฿ — ${note}`, "wallet", "/wallet");
  log(ctx, "user.balance", u.username, { amount, note });
  return { balance: bal };
});
api.post("/api/admin/users/:id/reset-password", admin, (ctx) => {
  const u = q.get("SELECT * FROM users WHERE id=?", int(ctx.params.id));
  if (!u) throw notFound();
  const temp = randCode("PW", 10);
  q.run("UPDATE users SET password_hash=?, token_ver=token_ver+1, must_change_pw=1 WHERE id=?", A.hashPassword(temp), u.id);
  log(ctx, "user.reset_password", u.username);
  return { password: temp };
});
api.post("/api/admin/users/:id/logout", admin, (ctx) => { q.run("UPDATE users SET token_ver=token_ver+1 WHERE id=?", int(ctx.params.id)); return { ok: true }; });
api.post("/api/admin/users/:id/disable-2fa", admin, (ctx) => { q.run("UPDATE users SET totp_enabled=0, totp_secret=NULL WHERE id=?", int(ctx.params.id)); log(ctx, "user.disable_2fa", `#${ctx.params.id}`); return { ok: true }; });
api.post("/api/admin/users", admin, (ctx) => {
  const username = str(ctx.body.username, 24), password = String(ctx.body.password || "");
  if (!/^[A-Za-z0-9_.-]{3,24}$/.test(username)) throw bad("ชื่อผู้ใช้ไม่ถูกต้อง");
  if (password.length < 8) throw bad("รหัสผ่านอย่างน้อย 8 ตัวอักษร");
  if (q.get("SELECT 1 x FROM users WHERE username=?", username)) throw bad("ชื่อผู้ใช้ซ้ำ");
  const role = ["member", "staff", "admin"].includes(ctx.body.role) ? ctx.body.role : "member";
  const id = q.run("INSERT INTO users(username,email,password_hash,role,referral_code) VALUES(?,?,?,?,?)", username, str(ctx.body.email, 120), A.hashPassword(password), role, S.genReferralCode()).id;
  log(ctx, "user.create", username, { role });
  return { id };
});

// ---------- coupons ----------
api.get("/api/admin/coupons", admin, () => ({ coupons: q.all("SELECT * FROM coupons ORDER BY id DESC LIMIT 300") }));
function couponFields(b) {
  if (!["percent", "fixed", "topup_gift"].includes(b.type)) throw bad("ชนิดคูปองไม่ถูกต้อง");
  const value = num(b.value);
  if (!(value > 0)) throw bad("มูลค่าต้องมากกว่า 0");
  if (b.type === "percent" && value > 100) throw bad("เปอร์เซ็นต์ต้องไม่เกิน 100");
  return {
    type: b.type, value, min_spend: Math.max(0, num(b.minSpend)), max_discount: num(b.maxDiscount) > 0 ? num(b.maxDiscount) : null,
    max_uses: int(b.maxUses, 100, 1, 1e7), per_user: int(b.perUser, 1, 1, 1000), expires_at: b.expiresAt ? new Date(b.expiresAt).toISOString() : null,
    product_id: int(b.productId) || null, category_id: int(b.categoryId) || null, active: b.active === undefined ? 1 : bool(b.active) ? 1 : 0, note: str(b.note, 200),
  };
}
api.post("/api/admin/coupons", admin, (ctx) => {
  const f = couponFields(ctx.body);
  const count = int(ctx.body.bulk, 1, 1, 200);
  const codes = [];
  for (let i = 0; i < count; i++) {
    const code = count === 1 ? str(ctx.body.code, 40).toUpperCase() || randCode(f.type === "topup_gift" ? "GIFT" : "CP", 6) : randCode(f.type === "topup_gift" ? "GIFT" : "CP", 8);
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(code)) throw bad("โค้ดใช้ได้เฉพาะ A-Z 0-9 _ - ความยาว 3-40");
    try {
      q.run("INSERT INTO coupons(code,type,value,min_spend,max_discount,max_uses,per_user,expires_at,product_id,category_id,active,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        code, f.type, f.value, f.min_spend, f.max_discount, f.max_uses, f.per_user, f.expires_at, f.product_id, f.category_id, f.active, f.note);
      codes.push(code);
    } catch (e) { if (/UNIQUE/.test(e.message)) throw bad(`โค้ด ${code} มีอยู่แล้ว`); throw e; }
  }
  log(ctx, "coupon.create", codes.join(",").slice(0, 100), f);
  return { codes };
});
api.put("/api/admin/coupons/:id", admin, (ctx) => {
  const cur = q.get("SELECT * FROM coupons WHERE id=?", int(ctx.params.id));
  if (!cur) throw notFound();
  const f = couponFields({ ...cur, minSpend: cur.min_spend, maxDiscount: cur.max_discount, maxUses: cur.max_uses, perUser: cur.per_user, expiresAt: cur.expires_at, productId: cur.product_id, categoryId: cur.category_id, ...ctx.body });
  q.run("UPDATE coupons SET type=?,value=?,min_spend=?,max_discount=?,max_uses=?,per_user=?,expires_at=?,product_id=?,category_id=?,active=?,note=? WHERE id=?",
    f.type, f.value, f.min_spend, f.max_discount, f.max_uses, f.per_user, f.expires_at, f.product_id, f.category_id, f.active, f.note, cur.id);
  log(ctx, "coupon.update", cur.code);
  return { ok: true };
});
api.del("/api/admin/coupons/:id", admin, (ctx) => { q.run("DELETE FROM coupons WHERE id=?", int(ctx.params.id)); log(ctx, "coupon.delete", `#${ctx.params.id}`); return { ok: true }; });

// ---------- reviews ----------
api.get("/api/admin/reviews", staff, () => ({
  reviews: q.all(`SELECT r.*, u.username, p.name product FROM reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id ORDER BY r.id DESC LIMIT 200`),
}));
api.put("/api/admin/reviews/:id", staff, (ctx) => {
  if (ctx.body.hidden !== undefined) q.run("UPDATE reviews SET hidden=? WHERE id=?", bool(ctx.body.hidden) ? 1 : 0, int(ctx.params.id));
  if (ctx.body.reply !== undefined) q.run("UPDATE reviews SET reply=? WHERE id=?", str(ctx.body.reply, 600), int(ctx.params.id));
  log(ctx, "review.update", `#${ctx.params.id}`, ctx.body);
  return { ok: true };
});
api.del("/api/admin/reviews/:id", admin, (ctx) => { q.run("DELETE FROM reviews WHERE id=?", int(ctx.params.id)); return { ok: true }; });

// ---------- tickets ----------
api.get("/api/admin/tickets", staff, ({ query }) => {
  const where = query.status ? "WHERE t.status=?" : "";
  const rows = q.all(`SELECT t.*, u.username FROM tickets t JOIN users u ON u.id=t.user_id ${where} ORDER BY (t.status='open') DESC, t.updated_at DESC LIMIT 200`, ...(query.status ? [query.status] : []));
  return { tickets: rows };
});
api.get("/api/admin/tickets/:code", staff, ({ params }) => {
  const t = q.get("SELECT t.*, u.username FROM tickets t JOIN users u ON u.id=t.user_id WHERE t.code=?", params.code);
  if (!t) throw notFound();
  const order = t.order_code ? q.get("SELECT id,code,total,status FROM orders WHERE code=?", t.order_code) : null;
  let items = [];
  if (order) items = q.all("SELECT id, product_name, refunded, replaced_of FROM order_items WHERE order_id=?", order.id);
  return { ticket: t, messages: q.all("SELECT sender,body,created_at FROM ticket_messages WHERE ticket_id=? ORDER BY id", t.id), order, items };
});
api.post("/api/admin/tickets/:code/reply", staff, (ctx) => {
  const t = q.get("SELECT * FROM tickets WHERE code=?", ctx.params.code);
  if (!t) throw notFound();
  const msg = str(ctx.body.message, 3000);
  if (!msg) throw bad("กรุณาพิมพ์ข้อความ");
  q.run("INSERT INTO ticket_messages(ticket_id,sender,user_id,body) VALUES(?,?,?,?)", t.id, "staff", ctx.user.id, msg);
  q.run("UPDATE tickets SET status=?, updated_at=datetime('now') WHERE id=?", ctx.body.close ? "closed" : "answered", t.id);
  ev.notify(t.user_id, `แอดมินตอบตั๋ว ${t.code}`, msg.slice(0, 120), "ticket", "/tickets/" + t.code);
  log(ctx, "ticket.reply", t.code);
  return { ok: true };
});
api.post("/api/admin/tickets/:code/status", staff, (ctx) => {
  if (!["open", "answered", "closed"].includes(ctx.body.status)) throw bad("สถานะไม่ถูกต้อง");
  q.run("UPDATE tickets SET status=?, updated_at=datetime('now') WHERE code=?", ctx.body.status, ctx.params.code);
  return { ok: true };
});

// ---------- settings ----------
const mask = (v) => (v ? "••••" + String(v).slice(-4) : "");
function settingsView() {
  const site = getSite(), s = getSecrets();
  return {
    site,
    secrets: {
      discordWebhook: mask(s.discordWebhook), telegramBotToken: mask(s.telegramBotToken), telegramChatId: s.telegramChatId,
      slipokUrl: s.slipokUrl, slipokKey: mask(s.slipokKey), truemoneyApiUrl: s.truemoneyApiUrl,
      aiKeys: Object.fromEntries(Object.entries(s.aiKeys || {}).map(([k, v]) => [k, mask(v)])),
    },
  };
}
api.get("/api/admin/settings", admin, ({ req }) => {
  // safe auto-fill: an authenticated admin's own browser tells us the public address (never taken from anonymous requests)
  try {
    if (!getSite().siteUrl && req.headers.origin && new URL(req.headers.origin).host === req.headers.host) saveSite({ siteUrl: req.headers.origin });
  } catch {}
  return settingsView();
});
api.put("/api/admin/settings", admin, (ctx) => {
  const { site, secrets } = ctx.body;
  if (site && typeof site === "object") {
    delete site.ai; // AI config has its own endpoint
    if (site.siteUrl !== undefined) { site.siteUrl = String(site.siteUrl).trim().replace(/\/+$/, ""); if (site.siteUrl && !/^https?:\/\/[^\s\/]+$/.test(site.siteUrl)) throw bad("ที่อยู่เว็บต้องเป็น https://โดเมน (ไม่ต้องมี / ต่อท้าย)"); }
    if (site.primaryColor && !/^#[0-9a-fA-F]{6}$/.test(site.primaryColor)) throw bad("สีหลักต้องเป็น #RRGGBB");
    if (site.accentColor && !/^#[0-9a-fA-F]{6}$/.test(site.accentColor)) throw bad("สีเน้นต้องเป็น #RRGGBB");
    saveSite(site);
  }
  if (secrets && typeof secrets === "object") {
    const patch = {};
    for (const k of ["discordWebhook", "telegramBotToken", "telegramChatId", "slipokUrl", "slipokKey", "truemoneyApiUrl"]) {
      if (typeof secrets[k] === "string" && !secrets[k].startsWith("••••")) patch[k] = secrets[k].trim();
    }
    if (patch.discordWebhook && !/^https:\/\/(?:[\w-]+\.)?discord(?:app)?\.com\/api\/webhooks\//.test(patch.discordWebhook)) throw bad("Discord Webhook URL ไม่ถูกต้อง");
    if (patch.slipokUrl && !/^https:\/\//.test(patch.slipokUrl)) throw bad("URL ต้องขึ้นต้นด้วย https://");
    saveSecrets(patch);
  }
  log(ctx, "settings.update", "", { keys: Object.keys(site || {}).concat(Object.keys(secrets || {})) });
  return settingsView();
});
api.post("/api/admin/notify-test", admin, async () => {
  await ev.alertAdmin(null, "🔔 ทดสอบการแจ้งเตือน", ["ถ้าคุณเห็นข้อความนี้ แปลว่าการเชื่อมต่อสำเร็จ"]);
  const last = q.get("SELECT target,ok,detail FROM webhook_logs ORDER BY id DESC LIMIT 1");
  return { ok: !!(last && last.ok), last };
});
api.get("/api/admin/webhook-logs", admin, () => ({ logs: q.all("SELECT * FROM webhook_logs ORDER BY id DESC LIMIT 50") }));

api.post("/api/admin/broadcast", admin, (ctx) => {
  const title = str(ctx.body.title, 100), body = str(ctx.body.body, 400);
  if (!title) throw bad("กรุณากรอกหัวข้อ");
  const users = q.all("SELECT id FROM users WHERE banned=0");
  tx(() => users.forEach((u) => q.run("INSERT INTO notifications(user_id,title,body,kind,link) VALUES(?,?,?,?,?)", u.id, title, body, "broadcast", str(ctx.body.link, 200))));
  ev.emitPublic("broadcast", { title, body });
  log(ctx, "broadcast", title, { recipients: users.length });
  return { sent: users.length };
});

// ---------- logs / backup / export ----------
api.get("/api/admin/audit", admin, ({ query }) => ({ logs: q.all("SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?", int(query.limit, 150, 1, 500)) }));
api.get("/api/admin/security-logs", admin, ({ query }) => ({ logs: q.all("SELECT * FROM security_logs ORDER BY id DESC LIMIT ?", int(query.limit, 150, 1, 500)) }));

api.get("/api/admin/backup", admin, async (ctx) => {
  const tmp = path.join(os.tmpdir(), `gamehub-backup-${Date.now()}.db`);
  await require("node:sqlite").backup(db, tmp);
  const buf = fs.readFileSync(tmp); fs.unlinkSync(tmp);
  log(ctx, "backup.download");
  ctx.res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="gamehub-${new Date().toISOString().slice(0, 10)}.db"`, "Content-Length": buf.length });
  ctx.res.end(buf);
  return { __handled: true };
});

api.get("/api/admin/export/:what", admin, (ctx) => {
  const w = ctx.params.what;
  const sets = {
    orders: ["SELECT o.code, u.username, o.subtotal, o.tier_discount, o.discount, o.fee, o.total, o.refunded, o.status, o.coupon_code, o.created_at FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC", ["code", "username", "subtotal", "tier_discount", "discount", "fee", "total", "refunded", "status", "coupon_code", "created_at"]],
    users: ["SELECT username,email,role,balance,points,total_spent,banned,created_at,last_login_at FROM users ORDER BY id", ["username", "email", "role", "balance", "points", "total_spent", "banned", "created_at", "last_login_at"]],
    topups: ["SELECT t.code,u.username,t.channel,t.amount,t.ref,t.status,t.verified_by,t.created_at FROM topups t JOIN users u ON u.id=t.user_id ORDER BY t.id DESC", ["code", "username", "channel", "amount", "ref", "status", "verified_by", "created_at"]],
    ledger: ["SELECT l.id,u.username,l.type,l.amount,l.balance_after,l.ref,l.note,l.created_at FROM ledger l JOIN users u ON u.id=l.user_id ORDER BY l.id DESC", ["id", "username", "type", "amount", "balance_after", "ref", "note", "created_at"]],
  };
  if (!sets[w]) throw notFound();
  const csv = toCSV(q.all(sets[w][0]), sets[w][1]);
  log(ctx, "export", w);
  ctx.res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${w}-${new Date().toISOString().slice(0, 10)}.csv"` });
  ctx.res.end(csv);
  return { __handled: true };
});

module.exports = { dashboard };
