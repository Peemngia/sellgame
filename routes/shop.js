"use strict";
// Public storefront + authenticated customer API.
const { q, tx, getSite, getSecrets, audit } = require("../lib/db");
const { api } = require("../lib/router");
const A = require("../lib/auth");
const S = require("../lib/services");
const ev = require("../lib/events");
const pay = require("../lib/payments");
const { saveImage } = require("../lib/uploads");
const { bad, notFound, forbidden, unauthorized, rateLimit, int, num, str, round2, randCode } = require("../lib/util");

// ---------- helpers ----------
function publicSite() {
  const s = getSite();
  const { ai, notify, ...rest } = s;
  return { ...rest, ai: { assistantEnabled: !!ai.assistantEnabled && s.features.assistant, assistantName: ai.assistantName } };
}
const catRow = (c) => ({ id: c.id, name: c.name, description: c.description, image: c.image, featured: !!c.featured, parentId: c.parent_id || 0, icon: c.icon || "" });
// category + all its descendants (max 3 levels deep)
function catFamily(id) {
  const ids = new Set([id]);
  for (let i = 0; i < 3; i++) for (const c of q.all("SELECT id,parent_id FROM categories")) if (ids.has(c.parent_id)) ids.add(c.id);
  return [...ids];
}

function newSession(u) { return A.signJWT({ id: u.id, v: u.token_ver }); }

const lockouts = new Map(); // username|ip -> { n, until }
function checkLock(key) {
  const l = lockouts.get(key);
  if (l && l.until > Date.now()) throw bad(`พยายามเข้าสู่ระบบผิดหลายครั้ง กรุณารอ ${Math.ceil((l.until - Date.now()) / 60000)} นาที`);
}
function recordFail(key) {
  const l = lockouts.get(key) || { n: 0, until: 0 };
  if (l.until && l.until < Date.now()) { l.n = 0; l.until = 0; }
  l.n++;
  if (l.n >= 5) { l.until = Date.now() + 10 * 60000; l.n = 0; }
  lockouts.set(key, l);
}

// ---------- bootstrap / catalog ----------
api.get("/api/health", () => ({ ok: true, time: new Date().toISOString() }));

api.get("/api/bootstrap", { optionalAuth: true }, ({ user }) => {
  const rewards = q.all("SELECT id,label,type,chance FROM gacha_rewards WHERE active=1 AND chance>0");
  const tot = rewards.reduce((s, r) => s + r.chance, 0) || 1;
  return {
    site: publicSite(),
    categories: (() => {
      const counts = Object.fromEntries(q.all("SELECT category_id c, COUNT(*) n FROM products WHERE active=1 GROUP BY category_id").map((r) => [r.c, r.n]));
      const rows = q.all("SELECT * FROM categories WHERE active=1 ORDER BY sort, id");
      return rows.map((c) => ({ ...catRow(c), count: catFamily(c.id).reduce((s, i) => s + (counts[i] || 0), 0) }));
    })(),
    banners: q.all("SELECT id,title,subtitle,image,link FROM banners WHERE active=1 ORDER BY sort, id"),
    shortcuts: q.all("SELECT id,title,description,icon FROM shortcuts ORDER BY sort, id"),
    faqs: q.all("SELECT id,question,answer FROM faqs ORDER BY sort, id"),
    gachaRewards: rewards.map((r) => ({ id: r.id, label: r.label, type: r.type, percent: Math.round((r.chance / tot) * 1000) / 10 })),
    stats: {
      members: q.get("SELECT COUNT(*) c FROM users").c,
      sold: q.get("SELECT COALESCE(SUM(sold_count),0) c FROM products").c,
      orders: q.get("SELECT COUNT(*) c FROM orders").c,
    },
    paymentMethods: {
      promptpay: !!(getSite().bank.promptpayEnabled && getSite().bank.promptpayId),
      truemoney: !!(getSite().truemoney.enabled && getSite().truemoney.phone),
      slipAuto: pay.slipConfigured(),
    },
  };
});

api.get("/api/products", { optionalAuth: true }, ({ query, user }) => {
  const where = ["p.active=1"], params = [];
  if (query.cat) { const fam = catFamily(int(query.cat)); where.push(`p.category_id IN (${fam.map(() => "?").join(",")})`); params.push(...fam); }
  if (query.q) {
    const like = `%${str(query.q, 60).replace(/[%_]/g, "")}%`;
    where.push("(p.name LIKE ? OR p.description LIKE ? OR p.tags LIKE ?)"); params.push(like, like, like);
  }
  if (query.min) { where.push("COALESCE(CASE WHEN p.sale_price>0 AND (p.sale_ends_at IS NULL OR p.sale_ends_at>?) THEN p.sale_price END,p.price)>=?"); params.push(new Date().toISOString(), num(query.min)); }
  if (query.max) { where.push("COALESCE(CASE WHEN p.sale_price>0 AND (p.sale_ends_at IS NULL OR p.sale_ends_at>?) THEN p.sale_price END,p.price)<=?"); params.push(new Date().toISOString(), num(query.max)); }
  if (query.featured === "1") where.push("p.featured=1");
  if (query.sale === "1") { where.push("p.sale_price>0 AND p.sale_price<p.price AND (p.sale_ends_at IS NULL OR p.sale_ends_at>?)"); params.push(new Date().toISOString()); }
  if (query.fav === "1" && user) { where.push("p.id IN (SELECT product_id FROM favorites WHERE user_id=?)"); params.push(user.id); }
  const stockSql = "(SELECT COUNT(*) FROM product_stocks s WHERE s.product_id=p.id AND s.status='available')";
  if (query.instock === "1") where.push(stockSql + ">0");
  const order = {
    new: "p.id DESC", popular: "p.sold_count DESC, p.id DESC", price_asc: "p.price ASC", price_desc: "p.price DESC",
    rating: "(SELECT COALESCE(AVG(rating),0) FROM reviews r WHERE r.product_id=p.id AND r.hidden=0) DESC",
  }[query.sort] || "p.featured DESC, p.sort ASC, p.id DESC";
  const limit = int(query.limit, 48, 1, 100), offset = int(query.offset, 0, 0);
  const total = q.get(`SELECT COUNT(*) c FROM products p WHERE ${where.join(" AND ")}`, ...params).c;
  const rows = q.all(`SELECT p.* FROM products p WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, limit, offset);
  const favs = user ? new Set(q.all("SELECT product_id FROM favorites WHERE user_id=?", user.id).map((r) => r.product_id)) : new Set();
  return { total, products: rows.map((p) => ({ ...S.publicProduct(p), favorite: favs.has(p.id) })) };
});

api.get("/api/products/:id", { optionalAuth: true }, ({ params, user }) => {
  const p = q.get("SELECT * FROM products WHERE id=? AND active=1", int(params.id));
  if (!p) throw notFound("ไม่พบสินค้า");
  q.run("UPDATE products SET views=views+1 WHERE id=?", p.id);
  const reviews = q.all(`SELECT r.id, r.rating, r.comment, r.reply, r.created_at, u.username FROM reviews r JOIN users u ON u.id=r.user_id
                         WHERE r.product_id=? AND r.hidden=0 ORDER BY r.id DESC LIMIT 30`, p.id)
    .map((r) => ({ ...r, username: r.username.slice(0, 2) + "***" }));
  const related = q.all("SELECT * FROM products WHERE active=1 AND category_id=? AND id<>? ORDER BY sold_count DESC LIMIT 4", p.category_id, p.id).map(S.publicProduct);
  let me = {};
  if (user) {
    me = {
      favorite: !!q.get("SELECT 1 x FROM favorites WHERE user_id=? AND product_id=?", user.id, p.id),
      canReview: !!q.get("SELECT 1 x FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.user_id=? AND oi.product_id=? AND oi.refunded=0", user.id, p.id),
      myReview: q.get("SELECT rating, comment FROM reviews WHERE user_id=? AND product_id=?", user.id, p.id) || null,
      restockSub: !!q.get("SELECT 1 x FROM restock_subs WHERE user_id=? AND product_id=?", user.id, p.id),
    };
  }
  return { product: S.publicProduct(p), reviews, related, me, category: catRow(q.get("SELECT * FROM categories WHERE id=?", p.category_id) || { id: 0, name: "-", description: "", image: "", featured: 0 }) };
});

api.get("/api/leaderboard", () => {
  const mask = (n) => (n.length <= 2 ? n[0] + "*" : n.slice(0, 2) + "*".repeat(Math.min(5, n.length - 2)));
  const buyers = q.all(`SELECT u.username, SUM(o.total) spent, COUNT(*) orders FROM orders o JOIN users u ON u.id=o.user_id
      WHERE o.status<>'refunded' AND o.created_at >= datetime('now','-30 days') GROUP BY u.id ORDER BY spent DESC LIMIT 10`)
    .map((r, i) => ({ rank: i + 1, name: mask(r.username), spent: Math.round(r.spent), orders: r.orders }));
  const products = q.all(`SELECT oi.product_id id, oi.product_name name, COUNT(*) sold FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE o.status<>'refunded' AND oi.refunded=0 AND o.created_at >= datetime('now','-30 days') GROUP BY oi.product_id ORDER BY sold DESC LIMIT 10`);
  return { buyers, products };
});
api.get("/api/suggest", ({ query }) => {
  const t = str(query.q, 40).replace(/[%_]/g, ""); if (t.length < 1) return { items: [] };
  return { items: q.all("SELECT id,name,price,image FROM products WHERE active=1 AND (name LIKE ? OR tags LIKE ?) ORDER BY sold_count DESC LIMIT 6", `%${t}%`, `%${t}%`).map((p) => ({ id: p.id, name: p.name, price: p.price, image: p.image })) };
});
api.get("/api/recent-sales", () =>
  q.all(`SELECT u.username, oi.product_name, o.created_at FROM orders o JOIN users u ON u.id=o.user_id JOIN order_items oi ON oi.order_id=o.id
         WHERE o.status<>'refunded' ORDER BY o.id DESC LIMIT 12`).map((r) => ({ user: r.username.slice(0, 2) + "***", product: r.product_name, at: r.created_at }))
);

// ---------- auth ----------
api.post("/api/auth/register", ({ body, ip }) => {
  rateLimit("reg:" + ip, 8, 3600e3);
  const username = str(body.username, 24), password = String(body.password || ""), email = str(body.email, 120);
  if (!/^[A-Za-z0-9_.-]{3,24}$/.test(username)) throw bad("ชื่อผู้ใช้ต้องเป็น a-z, 0-9, _ . - ความยาว 3-24 ตัวอักษร");
  if (password.length < 8) throw bad("รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad("รูปแบบอีเมลไม่ถูกต้อง");
  if (q.get("SELECT 1 x FROM users WHERE username=?", username)) throw bad("ชื่อผู้ใช้นี้ถูกใช้งานแล้ว");
  let referredBy = null;
  if (body.ref) {
    const r = q.get("SELECT id FROM users WHERE referral_code=?", str(body.ref, 20).toUpperCase());
    if (r) referredBy = r.id;
  }
  const id = q.run("INSERT INTO users(username,email,password_hash,role,referral_code,referred_by,last_ip,last_login_at) VALUES(?,?,?,?,?,?,?,datetime('now'))",
    username, email, A.hashPassword(password), "member", S.genReferralCode(), referredBy, ip).id;
  const u = q.get("SELECT * FROM users WHERE id=?", id);
  q.run("INSERT INTO security_logs(username,event,ip) VALUES(?,?,?)", username, "register", ip);
  ev.alertAdmin("newUser", "👤 สมาชิกใหม่", [username]);
  return { token: newSession(u), user: S.userPublic(u) };
});

api.post("/api/auth/login", ({ body, ip, req }) => {
  rateLimit("login:" + ip, 20, 60e3);
  const username = str(body.username, 40), password = String(body.password || "");
  const lk = "u:" + username.toLowerCase();
  checkLock(lk); checkLock("ip:" + ip);
  const u = q.get("SELECT * FROM users WHERE username=?", username);
  const ua = String(req.headers["user-agent"] || "").slice(0, 120);
  if (!u || !A.verifyPassword(password, u.password_hash)) {
    recordFail(lk); recordFail("ip:" + ip);
    q.run("INSERT INTO security_logs(username,event,ip,ua) VALUES(?,?,?,?)", username, "login_failed", ip, ua);
    throw new (require("../lib/util").HttpError)(401, "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
  }
  if (u.banned) throw forbidden("บัญชีนี้ถูกระงับการใช้งาน");
  if (u.totp_enabled) {
    if (!body.totp) return { needs2fa: true };
    if (!A.verifyTotp(u.totp_secret, body.totp)) {
      recordFail(lk);
      q.run("INSERT INTO security_logs(username,event,ip,ua) VALUES(?,?,?,?)", username, "2fa_failed", ip, ua);
      throw new (require("../lib/util").HttpError)(401, "รหัส 2FA ไม่ถูกต้อง");
    }
  }
  if (A.needsRehash(u.password_hash)) q.run("UPDATE users SET password_hash=? WHERE id=?", A.hashPassword(password), u.id);
  q.run("UPDATE users SET last_login_at=datetime('now'), last_ip=? WHERE id=?", ip, u.id);
  q.run("INSERT INTO security_logs(username,event,ip,ua) VALUES(?,?,?,?)", u.username, "login", ip, ua);
  lockouts.delete(lk);
  return { token: newSession(u), user: S.userPublic(u) };
});

// ---------- me ----------
api.get("/api/me", { auth: "user" }, ({ user }) => {
  const unread = q.get("SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read=0", user.id).c;
  const cart = null;
  return { user: S.userPublic(user), unread, gacha: S.gachaState(user.id), cart };
});

api.post("/api/me/password", { auth: "user" }, ({ user, body, ip }) => {
  rateLimit("pw:" + user.id, 6, 600e3);
  if (!A.verifyPassword(String(body.current || ""), user.password_hash)) throw bad("รหัสผ่านปัจจุบันไม่ถูกต้อง");
  const np = String(body.password || "");
  if (np.length < 8) throw bad("รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร");
  q.run("UPDATE users SET password_hash=?, token_ver=token_ver+1, must_change_pw=0 WHERE id=?", A.hashPassword(np), user.id);
  const u = q.get("SELECT * FROM users WHERE id=?", user.id);
  q.run("INSERT INTO security_logs(username,event,ip) VALUES(?,?,?)", user.username, "password_changed", ip);
  return { ok: true, token: newSession(u) };
});

api.post("/api/me/email", { auth: "user" }, ({ user, body }) => {
  const email = str(body.email, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad("รูปแบบอีเมลไม่ถูกต้อง");
  q.run("UPDATE users SET email=? WHERE id=?", email, user.id);
  return { ok: true };
});

api.post("/api/me/2fa/setup", { auth: "user" }, ({ user }) => {
  const secret = A.newTotpSecret();
  q.run("UPDATE users SET totp_secret=?, totp_enabled=0 WHERE id=?", secret, user.id);
  return { secret, uri: A.totpUri(secret, user.username, getSite().storeName) };
});
api.post("/api/me/2fa/enable", { auth: "user" }, ({ user, body }) => {
  const u = q.get("SELECT totp_secret FROM users WHERE id=?", user.id);
  if (!u.totp_secret || !A.verifyTotp(u.totp_secret, body.code)) throw bad("รหัส 6 หลักไม่ถูกต้อง");
  q.run("UPDATE users SET totp_enabled=1 WHERE id=?", user.id);
  return { ok: true };
});
api.post("/api/me/2fa/disable", { auth: "user" }, ({ user, body }) => {
  if (!A.verifyPassword(String(body.password || ""), user.password_hash)) throw bad("รหัสผ่านไม่ถูกต้อง");
  if (user.totp_enabled && !A.verifyTotp(user.totp_secret, body.code)) throw bad("รหัส 2FA ไม่ถูกต้อง");
  q.run("UPDATE users SET totp_enabled=0, totp_secret=NULL WHERE id=?", user.id);
  return { ok: true };
});

api.get("/api/me/wallet", { auth: "user" }, ({ user, query }) => {
  const limit = int(query.limit, 50, 1, 200), offset = int(query.offset, 0, 0);
  return {
    balance: user.balance, points: user.points,
    ledger: q.all("SELECT id,type,amount,balance_after,ref,note,created_at FROM ledger WHERE user_id=? ORDER BY id DESC LIMIT ? OFFSET ?", user.id, limit, offset),
    topups: q.all("SELECT id,code,channel,amount,ref,status,note,created_at,decided_at FROM topups WHERE user_id=? ORDER BY id DESC LIMIT 30", user.id),
  };
});

api.get("/api/me/referral", { auth: "user" }, ({ user }) => {
  const site = getSite();
  const friends = q.all("SELECT username, referral_rewarded, created_at FROM users WHERE referred_by=? ORDER BY id DESC", user.id)
    .map((f) => ({ username: f.username.slice(0, 2) + "***", rewarded: !!f.referral_rewarded, at: f.created_at }));
  const earned = q.get("SELECT COALESCE(SUM(amount),0) s FROM ledger WHERE user_id=? AND type='referral'", user.id).s;
  return { code: user.referral_code, bonus: site.referral.bonus, minOrder: site.referral.minOrder, friends, earned };
});

api.post("/api/me/checkin", { auth: "user" }, ({ user }) => S.dailyCheckin(user.id));
api.post("/api/me/points/redeem", { auth: "user" }, ({ user, body }) => S.redeemPoints(user.id, body.points));

api.get("/api/gacha", { auth: "user" }, ({ user }) => ({
  ...S.gachaState(user.id),
  history: q.all("SELECT label,cost,created_at FROM gacha_spins WHERE user_id=? ORDER BY id DESC LIMIT 10", user.id),
}));
api.post("/api/gacha/spin", { auth: "user" }, ({ user }) => { rateLimit("gacha:" + user.id, 20, 60e3); return S.spinGacha(user.id); });

// ---------- favorites / restock / reviews ----------
api.post("/api/favorites/:id", { auth: "user" }, ({ user, params }) => {
  const pid = int(params.id);
  if (!q.get("SELECT 1 x FROM products WHERE id=?", pid)) throw notFound();
  const has = q.get("SELECT 1 x FROM favorites WHERE user_id=? AND product_id=?", user.id, pid);
  if (has) q.run("DELETE FROM favorites WHERE user_id=? AND product_id=?", user.id, pid);
  else q.run("INSERT INTO favorites(user_id,product_id) VALUES(?,?)", user.id, pid);
  return { favorite: !has };
});
api.post("/api/products/:id/restock-alert", { auth: "user" }, ({ user, params }) => {
  const pid = int(params.id);
  const has = q.get("SELECT 1 x FROM restock_subs WHERE user_id=? AND product_id=?", user.id, pid);
  if (has) q.run("DELETE FROM restock_subs WHERE user_id=? AND product_id=?", user.id, pid);
  else q.run("INSERT INTO restock_subs(user_id,product_id) VALUES(?,?)", user.id, pid);
  return { subscribed: !has };
});
api.post("/api/products/:id/review", { auth: "user" }, ({ user, params, body }) => {
  rateLimit("rev:" + user.id, 10, 600e3);
  if (!getSite().features.reviews) throw bad("ปิดระบบรีวิว");
  S.addReview(user.id, int(params.id), body.rating, body.comment);
  return { ok: true };
});

// ---------- notifications ----------
api.get("/api/notifications", { auth: "user" }, ({ user }) => ({
  items: q.all("SELECT id,title,body,kind,link,read,created_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50", user.id),
  unread: q.get("SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read=0", user.id).c,
}));
api.post("/api/notifications/read", { auth: "user" }, ({ user }) => { q.run("UPDATE notifications SET read=1 WHERE user_id=?", user.id); return { ok: true }; });

// ---------- cart / checkout ----------
api.post("/api/cart/quote", { auth: "user" }, ({ user, body }) => {
  const qt = S.quote(user.id, body.items, body.couponCode);
  return {
    subtotal: qt.subtotal, tier: { name: qt.tier.name, discount: qt.tier.discount }, tierDiscount: qt.tierDiscount, discount: qt.discount, fee: qt.fee, total: qt.total,
    balance: qt.user.balance, coupon: qt.coupon ? qt.coupon.code : null,
    lines: qt.lines.map((l) => ({ productId: l.product.id, name: l.product.name, qty: l.qty, unit: l.unit })),
  };
});
api.post("/api/checkout", { auth: "user" }, ({ user, body }) => {
  rateLimit("co:" + user.id, 15, 60e3);
  if (getSite().maintenanceMode && user.role === "member") throw bad(getSite().maintenanceMessage);
  return S.checkout(user.id, body.items, body.couponCode);
});

// ---------- orders ----------
function orderView(o, withSecrets) {
  const items = q.all(`SELECT oi.id, oi.product_id, oi.product_name, oi.unit_price, oi.refunded, oi.replaced_of, ps.secret_enc, ps.sold_at,
                              (SELECT warranty_hours FROM products WHERE id=oi.product_id) wh
                       FROM order_items oi LEFT JOIN product_stocks ps ON ps.id=oi.stock_id WHERE oi.order_id=? ORDER BY oi.id`, o.id);
  return {
    code: o.code, status: o.status, subtotal: o.subtotal, tierDiscount: o.tier_discount, discount: o.discount, fee: o.fee, total: o.total,
    refunded: o.refunded, couponCode: o.coupon_code, pointsEarned: o.points_earned, createdAt: o.created_at,
    items: items.map((i) => {
      const until = new Date(new Date((i.sold_at || o.created_at) + "Z").getTime() + (i.wh ?? 24) * 3600e3);
      return {
        id: i.id, productId: i.product_id, name: i.product_name, price: i.unit_price, refunded: !!i.refunded, replaced: !!i.replaced_of,
        secret: withSecrets && !i.refunded && i.secret_enc ? A.decrypt(i.secret_enc) : undefined,
        claimable: !i.refunded && until > new Date(), claimUntil: until.toISOString(),
      };
    }),
  };
}
api.get("/api/me/orders", { auth: "user" }, ({ user, query }) => {
  const rows = q.all("SELECT * FROM orders WHERE user_id=? ORDER BY id DESC LIMIT ? OFFSET ?", user.id, int(query.limit, 30, 1, 100), int(query.offset, 0, 0));
  return { orders: rows.map((o) => orderView(o, true)) };
});
api.get("/api/me/orders/:code", { auth: "user" }, ({ user, params }) => {
  const o = q.get("SELECT * FROM orders WHERE code=? AND user_id=?", params.code, user.id);
  if (!o) throw notFound("ไม่พบออเดอร์");
  return orderView(o, true);
});

api.post("/api/orders/:code/claim", { auth: "user" }, ({ user, params, body }) => {
  rateLimit("claim:" + user.id, 6, 3600e3);
  const o = q.get("SELECT * FROM orders WHERE code=? AND user_id=?", params.code, user.id);
  if (!o) throw notFound("ไม่พบออเดอร์");
  const view = orderView(o, false);
  const item = view.items.find((i) => i.id === int(body.itemId));
  if (!item) throw bad("กรุณาเลือกสินค้าที่มีปัญหา");
  if (!item.claimable) throw bad("สินค้านี้หมดระยะเวลารับประกันแล้ว หรือถูกคืนเงินไปแล้ว");
  const reason = str(body.reason, 1000);
  if (reason.length < 5) throw bad("กรุณาอธิบายปัญหาอย่างน้อย 5 ตัวอักษร");
  return createTicket(user, { subject: `เคลมสินค้า: ${item.name}`, category: "claim", orderCode: o.code, message: `[รายการ #${item.id}] ${reason}` });
});

// ---------- tickets ----------
function createTicket(user, { subject, category, orderCode, message }) {
  subject = str(subject, 120); message = str(message, 3000);
  if (subject.length < 3 || message.length < 3) throw bad("กรุณากรอกหัวข้อและรายละเอียด");
  const open = q.get("SELECT COUNT(*) c FROM tickets WHERE user_id=? AND status<>'closed'", user.id).c;
  if (open >= 10) throw bad("คุณมีตั๋วที่ยังไม่ปิดมากเกินไป");
  const code = randCode("TK", 6);
  const id = tx(() => {
    const t = q.run("INSERT INTO tickets(code,user_id,subject,category,order_code) VALUES(?,?,?,?,?)", code, user.id, subject, ["general", "claim", "payment"].includes(category) ? category : "general", orderCode || null);
    q.run("INSERT INTO ticket_messages(ticket_id,sender,user_id,body) VALUES(?,?,?,?)", t.id, "user", user.id, message);
    return t.id;
  });
  ev.emitStaff("admin_event", { kind: "ticket", text: `ตั๋วใหม่ ${code}: ${subject}` });
  ev.alertAdmin("ticket", "🎫 ตั๋วแจ้งปัญหาใหม่", [`${user.username}: ${subject}`, orderCode ? `ออเดอร์: ${orderCode}` : ""], 0xef4444);
  return { id, code };
}
api.post("/api/tickets", { auth: "user" }, ({ user, body }) => { rateLimit("tk:" + user.id, 8, 3600e3); return createTicket(user, body); });
api.get("/api/tickets", { auth: "user" }, ({ user }) => ({
  tickets: q.all("SELECT code,subject,category,order_code,status,created_at,updated_at FROM tickets WHERE user_id=? ORDER BY updated_at DESC, id DESC", user.id),
}));
api.get("/api/tickets/:code", { auth: "user" }, ({ user, params }) => {
  const t = q.get("SELECT * FROM tickets WHERE code=? AND user_id=?", params.code, user.id);
  if (!t) throw notFound();
  return { ticket: t, messages: q.all("SELECT sender,body,created_at FROM ticket_messages WHERE ticket_id=? ORDER BY id", t.id) };
});
api.post("/api/tickets/:code/reply", { auth: "user" }, ({ user, params, body }) => {
  rateLimit("tkr:" + user.id, 30, 600e3);
  const t = q.get("SELECT * FROM tickets WHERE code=? AND user_id=?", params.code, user.id);
  if (!t) throw notFound();
  if (t.status === "closed") throw bad("ตั๋วนี้ถูกปิดแล้ว");
  const msg = str(body.message, 3000);
  if (!msg) throw bad("กรุณาพิมพ์ข้อความ");
  q.run("INSERT INTO ticket_messages(ticket_id,sender,user_id,body) VALUES(?,?,?,?)", t.id, "user", user.id, msg);
  q.run("UPDATE tickets SET status='open', updated_at=datetime('now') WHERE id=?", t.id);
  ev.emitStaff("admin_event", { kind: "ticket", text: `ลูกค้าตอบกลับตั๋ว ${t.code}` });
  return { ok: true };
});
api.post("/api/tickets/:code/close", { auth: "user" }, ({ user, params }) => {
  q.run("UPDATE tickets SET status='closed', updated_at=datetime('now') WHERE code=? AND user_id=?", params.code, user.id);
  return { ok: true };
});


// ---------- one-tap top-up review from Discord/Telegram (signed 24h link; no login) ----------
const hesc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const reviewToken = (t) => { const p = A.verifyJWT(t); if (!p || p.k !== "tpa") throw bad("ลิงก์หมดอายุหรือไม่ถูกต้อง"); return p; };
function htmlPage(res, status, body) {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
  res.end(`<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>ตรวจรายการเติมเงิน</title>
<style>body{font-family:system-ui,sans-serif;background:#f4f5f7;margin:0;padding:16px;color:#111}main{max-width:460px;margin:20px auto;background:#fff;border-radius:16px;padding:20px;box-shadow:0 4px 20px #0001}h1{font-size:1.2rem;margin:0 0 12px}dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:0 0 14px}dt{color:#667}img{max-width:100%;border-radius:10px;margin:8px 0}button{width:100%;padding:13px;border:0;border-radius:10px;font-size:1rem;font-weight:600;cursor:pointer;margin-top:8px}.ok{background:#16a34a;color:#fff}.no{background:#dc2626;color:#fff}input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #ccd;border-radius:8px}.msg{padding:12px;border-radius:10px;background:#eef}</style></head><body><main>${body}</main></body></html>`);
  return { __handled: true };
}
api.get("/api/topup-review", ({ query, res, ip }) => {
  rateLimit("tpr:" + ip, 60, 60e3);
  let p; try { p = reviewToken(query.t); } catch (e) { return htmlPage(res, 400, `<h1>⚠️ ${hesc(e.message)}</h1><p>เปิดหน้าแอดมิน → เติมเงิน เพื่อตรวจรายการแทน</p>`); }
  const t = q.get("SELECT t.*, u.username FROM topups t JOIN users u ON u.id=t.user_id WHERE t.id=?", p.id);
  if (!t) return htmlPage(res, 404, "<h1>ไม่พบรายการ</h1>");
  const done = t.status !== "pending";
  return htmlPage(res, 200, `<h1>💳 ตรวจรายการเติมเงิน</h1><dl><dt>รหัส</dt><dd>${hesc(t.code)}</dd><dt>ลูกค้า</dt><dd>${hesc(t.username)}</dd><dt>ยอด</dt><dd><b>฿${hesc(t.amount)}</b></dd><dt>ช่องทาง</dt><dd>${hesc(t.channel)}</dd><dt>ความเสี่ยง</dt><dd>${hesc(t.risk_score)}/100 ${hesc(t.risk_notes)}</dd><dt>สถานะ</dt><dd>${hesc(t.status)}</dd></dl>
${t.slip_path ? `<img src="/api/topup-review/slip?t=${hesc(query.t)}" alt="สลิป">` : ""}
${done ? `<div class="msg">รายการนี้ถูกดำเนินการแล้ว (${hesc(t.status)})</div>` : `<p style="color:#667;font-size:.9rem">ตรวจยอดและชื่อผู้โอนในแอปธนาคารให้ตรงก่อนอนุมัติ</p><form method="post" action="/api/topup-review"><input type="hidden" name="t" value="${hesc(query.t)}"><button class="ok" name="action" value="approve">✅ อนุมัติ เติม ฿${hesc(t.amount)}</button><input name="reason" placeholder="เหตุผล (กรณีปฏิเสธ)" style="margin-top:12px"><button class="no" name="action" value="reject">❌ ปฏิเสธ</button></form>`}`);
});
api.get("/api/topup-review/slip", ({ query, res, ip }) => {
  rateLimit("tprs:" + ip, 60, 60e3);
  const p = reviewToken(query.t);
  const t = q.get("SELECT slip_path FROM topups WHERE id=?", p.id);
  const f = t && t.slip_path ? require("path").basename(t.slip_path) : "";
  const full = f && require("path").join(require("../lib/uploads").SLIPS, f);
  if (!full || !require("fs").existsSync(full)) throw notFound();
  const ext = require("path").extname(f).slice(1);
  res.writeHead(200, { "Content-Type": ext === "jpg" ? "image/jpeg" : "image/" + ext, "Cache-Control": "private, max-age=600", "X-Robots-Tag": "noindex" });
  res.end(require("fs").readFileSync(full));
  return { __handled: true };
});
api.post("/api/topup-review", { lenient: true, limit: 8 * 1024 }, ({ body, res, ip }) => {
  rateLimit("tprp:" + ip, 30, 60e3);
  let p; try { p = reviewToken(body.t); } catch (e) { return htmlPage(res, 400, `<h1>⚠️ ${hesc(e.message)}</h1>`); }
  try {
    if (body.action === "approve") { const t = S.approveTopup(p.id, "discord"); audit({ username: "discord-link" }, "topup.approve", t.code, "", "discord", ip); return htmlPage(res, 200, `<h1>✅ อนุมัติแล้ว</h1><div class="msg">เติมเครดิต ฿${hesc(t.amount)} ให้ลูกค้าเรียบร้อย</div>`); }
    if (body.action === "reject") { const t = S.rejectTopup(p.id, "discord", str(body.reason, 200)); audit({ username: "discord-link" }, "topup.reject", t.code, "", "discord", ip); return htmlPage(res, 200, `<h1>❌ ปฏิเสธแล้ว</h1><div class="msg">แจ้งลูกค้าแล้ว</div>`); }
  } catch (e) { return htmlPage(res, 400, `<h1>⚠️ ทำรายการไม่ได้</h1><div class="msg">${hesc(e.message)}</div>`); }
  return htmlPage(res, 400, "<h1>คำสั่งไม่ถูกต้อง</h1>");
});

// ---------- top-up ----------
api.get("/api/topup/info", { auth: "user" }, () => {
  const s = getSite();
  return {
    min: s.topup.min, max: s.topup.max,
    promptpay: s.bank.promptpayEnabled && s.bank.promptpayId ? { id: s.bank.promptpayId, name: s.bank.accountName } : null,
    bank: s.bank.accountNumber ? { bankName: s.bank.bankName, accountNumber: s.bank.accountNumber, accountName: s.bank.accountName } : null,
    truemoney: s.truemoney.enabled && s.truemoney.phone ? { phone: s.truemoney.phone } : null,
    slipAuto: pay.slipConfigured(),
    auto: !!(s.bank.promptpayEnabled && s.bank.promptpayId && s.bank.autoMatch && getSecrets().bankWebhookKey),
    autoMinutes: S.autoMinutes(),
  };
});

function checkAmount(amount) {
  const s = getSite().topup;
  amount = round2(num(amount));
  if (!(amount >= s.min)) throw bad(`ขั้นต่ำการเติมเงิน ฿${s.min}`);
  if (amount > s.max) throw bad(`สูงสุดต่อครั้ง ฿${s.max}`);
  return amount;
}

api.post("/api/topup/auto", { auth: "user" }, ({ user, body }) => {
  rateLimit("topup-auto:" + user.id, 10, 600e3);
  const s = getSite();
  if (!(s.bank.promptpayEnabled && s.bank.promptpayId && s.bank.autoMatch && getSecrets().bankWebhookKey)) throw bad("ระบบเติมเงินอัตโนมัติยังไม่เปิดใช้งาน");
  const base = Math.floor(checkAmount(body.amount));
  const t = S.createAutoTopup(user.id, base);
  return { code: t.code, amount: t.amount, status: t.status, expiresAt: S.autoExpiresAt(t) };
});
api.get("/api/topup/auto/:code", { auth: "user" }, ({ user, params }) => {
  const t = q.get("SELECT * FROM topups WHERE code=? AND user_id=? AND channel='promptpay_auto'", params.code, user.id);
  if (!t) throw notFound();
  return { status: t.status, amount: t.amount, expiresAt: S.autoExpiresAt(t) };
});
// Bank-notification webhook: your phone (SMS forwarder app) posts the "money received" text here.
api.post("/api/webhook/bank", { lenient: true, limit: 20 * 1024 }, ({ body, query, req, ip }) => {
  rateLimit("bankhook:" + ip, 120, 60e3);
  const key = getSecrets().bankWebhookKey;
  const given = String(req.headers["x-webhook-key"] || query.key || body.key || "");
  const a = Buffer.from(given), b = Buffer.from(key || "");
  if (!key || a.length !== b.length || !require("crypto").timingSafeEqual(a, b)) { rateLimit("bankhook-bad:" + ip, 10, 600e3); throw unauthorized("invalid key"); }
  const text = body.text ?? body.message ?? body.body ?? body.sms ?? body.content ?? "";
  if (!String(text).trim()) throw bad("ไม่พบข้อความ (ส่งฟิลด์ text หรือ message)");
  const r = S.handleBankEvent(text);
  return { ok: true, status: r.status };
});

api.post("/api/topup/slip", { auth: "user", limit: 9 * 1024 * 1024 }, async ({ user, body }) => {
  rateLimit("slip:" + user.id, 6, 600e3);
  if (!getSite().bank.slipEnabled) throw bad("ปิดรับการเติมเงินด้วยสลิป");
  const amount = checkAmount(body.amount);
  const img = saveImage(body.image, { prefix: "slip", priv: true, maxBytes: 6 * 1024 * 1024 });
  const refIn = str(body.ref, 80);
  if (q.get("SELECT 1 x FROM topups WHERE slip_hash=? AND status<>'rejected'", img.hash)) throw bad("สลิปนี้ถูกใช้งานไปแล้ว");
  if (S.strikes(user.username) >= 2) throw forbidden("บัญชีนี้ถูกจำกัดการเติมเงินด้วยสลิป เนื่องจากส่งสลิปปลอม กรุณาติดต่อแอดมิน");
  const risk = S.topupRisk(user.id, amount, !!refIn);
  const qrIn = str(body.qr, 600);
  const chk = require("../lib/slipcheck").analyze(img.buf, qrIn);
  if (chk.score) { risk.score = Math.min(100, risk.score + chk.score); risk.notes = [risk.notes, ...chk.notes].filter(Boolean).join(" · "); }
  const qrRef = chk.qr.structured ? `txn:${chk.qr.ref}` : qrIn ? "qr:" + A.fingerprint(qrIn).slice(0, 24) : "";          // same real slip re-saved as a new image is still caught
  if (qrRef && q.get("SELECT 1 x FROM topups WHERE ref=? AND status<>'rejected'", qrRef)) throw bad("สลิปนี้ถูกใช้งานไปแล้ว");
  let status = "pending", verifiedBy = null, ref = refIn || qrRef, final = amount, autoNote = "";
  try {
    const r = await pay.verifySlipOK(img.buf, amount, str(body.qr, 600));
    if (!r.ok) throw bad("ตรวจสลิปไม่ผ่าน: " + r.reason);
    if (Math.abs(r.amount - amount) > 0.009) throw bad(`ยอดในสลิป ฿${r.amount} ไม่ตรงกับยอดที่แจ้ง ฿${amount}`);
    status = "approved"; verifiedBy = "auto:slipok"; ref = r.ref; final = r.amount;
  } catch (e) {
    if (!(e instanceof pay.Unavailable)) throw e;
    autoNote = "รอแอดมินตรวจสอบ";
    if (S.trustAutoApprove(user.id, amount, risk, chk.qr.crcOk && chk.qr.structured)) { status = "approved"; verifiedBy = "auto:trust"; }
  }
  const t = S.createTopup({ userId: user.id, channel: "promptpay", amount: final, ref, slipPath: img.file, slipHash: img.hash, status, verifiedBy, risk });
  return { ok: true, status: t.status, code: t.code, message: t.status === "approved" ? `เติมเงิน ฿${final} สำเร็จ` : "ส่งสลิปแล้ว รอแอดมินตรวจสอบ (โดยปกติไม่เกิน 10 นาที)" + (autoNote ? "" : "") };
});

api.post("/api/topup/truemoney", { auth: "user" }, async ({ user, body }) => {
  rateLimit("tm:" + user.id, 8, 600e3);
  if (!getSite().truemoney.enabled) throw bad("ปิดรับเติมเงินด้วยอั่งเปา");
  const m = /[?&]v=([0-9A-Za-z]{18,40})/.exec(String(body.link || "")) || /^([0-9A-Za-z]{18,40})$/.exec(String(body.link || "").trim());
  if (!m) throw bad("ลิงก์ซองอั่งเปาไม่ถูกต้อง (ต้องมี ?v=...)");
  const hash = m[1];
  if (q.get("SELECT 1 x FROM topups WHERE channel='truemoney' AND ref=? AND status<>'rejected'", hash)) throw bad("ซองนี้ถูกส่งเข้าระบบแล้ว");
  try {
    const r = await pay.redeemTrueMoney(hash);
    if (!r.ok) throw bad(r.reason);
    const t = S.createTopup({ userId: user.id, channel: "truemoney", amount: r.amount, ref: hash, status: "approved", verifiedBy: "auto:truemoney" });
    return { ok: true, status: "approved", amount: r.amount, message: `รับซองสำเร็จ เติมเครดิต ฿${r.amount}`, code: t.code };
  } catch (e) {
    if (!(e instanceof pay.Unavailable)) throw e;
    const amt = checkAmount(body.amount);
    const t = S.createTopup({ userId: user.id, channel: "truemoney", amount: amt, ref: hash, risk: S.topupRisk(user.id, amt, true), note: "ลิงก์: " + str(body.link, 200) });
    return { ok: true, status: "pending", code: t.code, message: "ระบบรับซองอัตโนมัติยังไม่พร้อม ส่งให้แอดมินตรวจสอบและรับซองให้แล้ว" };
  }
});

api.post("/api/topup/redeem", { auth: "user" }, ({ user, body }) => {
  rateLimit("gift:" + user.id, 10, 600e3);
  return S.redeemGiftCode(user.id, body.code);
});

// ---------- realtime stream ----------
api.get("/api/stream", { optionalAuth: false }, ({ req, res, query }) => {
  const { authenticate } = require("../lib/router");
  const u = query.token ? authenticate(req, query.token) : null;
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.write("retry: 5000\n\n");
  ev.addClient(res, u ? u.id : 0, u ? u.role : "guest");
  res.write(`event: hello\ndata: ${JSON.stringify({ auth: !!u })}\n\n`);
  return { __handled: true };
});

module.exports = { publicSite, createTicket };
