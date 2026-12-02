require("dotenv").config();
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const path = require("path");
const { run, get, all, initDB } = require("./db");

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString("hex");

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "กรุณาเข้าสู่ระบบ" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Session หมดอายุ กรุณาเข้าสู่ระบบใหม่" });
  }
}

// Unified Auth endpoint (compatible with frontend!)
app.post("/api/auth", async (req, res) => {
  try {
    const { action, username, email, password } = req.body || {};
    const cleanUser = String(username || "").trim().slice(0, 40);
    if (action === "register") {
      if (!cleanUser || !password) return res.status(400).json({ error: "กรอกชื่อผู้ใช้และรหัสผ่าน" });
      const existing = await get(`SELECT id FROM users WHERE username = ?`, [cleanUser]);
      if (existing) return res.status(400).json({ error: "ชื่อผู้ใช้นี้ถูกใช้งานแล้ว" });
      const countRow = await get(`SELECT COUNT(*) AS c FROM users`);
      const role = countRow.c === 0 ? "admin" : "member";
      const hash = await bcrypt.hash(password, 10);
      const r = await run(`INSERT INTO users (username, email, password_hash, role, balance) VALUES (?, ?, ?, ?, 0)`, [cleanUser, email || "", hash, role]);
      const user = await get(`SELECT id, username, email, role, balance FROM users WHERE id = ?`, [r.lastID]);
      const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
      return res.json({ token, user });
    }
    if (action === "login") {
      const user = await get(`SELECT * FROM users WHERE username = ?`, [cleanUser]);
      if (!user || !(await bcrypt.compare(password, user.password_hash))) {
        return res.status(401).json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" });
      }
      if (user.banned) return res.status(403).json({ error: "บัญชีนี้ถูกระงับการใช้งาน" });
      const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
      return res.json({ token, user: { id: user.id, username: user.username, email: user.email, role: user.role, balance: Number(user.balance || 0) } });
    }
    res.status(400).json({ error: "Unknown action" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Unified Store Sync endpoint (shared SQLite DB across all browsers & devices!)
app.get("/api/store-sync", async (req, res) => {
  try {
    const countRow = await get(`SELECT COUNT(*) AS c FROM users`);
    const row = await get(`SELECT value FROM settings WHERE key = 'store_state'`);
    const store = row ? JSON.parse(row.value) : null;
    let publicStore = null;
    if (store) {
      const publicProducts = (store.products || []).map(p => ({
        ...p,
        stockCount: Array.isArray(p.stock) ? p.stock.length : (p.stockCount || 0),
        stock: new Array(Array.isArray(p.stock) ? p.stock.length : (p.stockCount || 0)).fill("LOCKED")
      }));
      publicStore = {
        settings: { ...store.settings, ai: undefined, webhook: undefined },
        categories: store.categories || [],
        products: publicProducts,
        carousels: store.carousels || [],
        shortcuts: store.shortcuts || [],
        reviews: store.reviews || [],
        gachaRewards: store.gachaRewards || [],
        soldCount: store.soldCount || 0
      };
    }
    res.json({ online: true, usersCount: countRow.c || 0, hasAdmin: countRow.c > 0, store: publicStore });
  } catch (err) {
    res.status(500).json({ online: false, error: err.message });
  }
});

app.post("/api/store-sync", authMiddleware, async (req, res) => {
  try {
    const body = req.body || {};
    if (body.action === "me") {
      const u = await get(`SELECT id, username, email, role, balance, banned FROM users WHERE id = ?`, [req.user.id]);
      const row = await get(`SELECT value FROM settings WHERE key = 'store_state'`);
      const store = row ? JSON.parse(row.value) : {};
      const myOrders = (store.orders || []).filter(o => o.userId === u.id || o.username === u.username);
      const myTopups = (store.topups || []).filter(t => t.userId === u.id || t.username === u.username);
      return res.json({ user: u, myOrders, myTopups });
    }
    if (body.action === "redeem") {
      const code = String(body.code || "").trim().toUpperCase();
      const row = await get(`SELECT value FROM settings WHERE key = 'store_state'`);
      const store = row ? JSON.parse(row.value) : null;
      const cp = store && (store.coupons || []).find(c => c.code.toUpperCase() === code && c.type === "redeem_topup" && c.active && c.used < c.maxUses);
      if (!cp) return res.status(400).json({ error: "กิ๊ฟโค้ดไม่ถูกต้องหรือถูกใช้ครบแล้ว" });
      cp.used += 1;
      const amt = Number(cp.value || 0);
      await run(`UPDATE users SET balance = balance + ? WHERE id = ?`, [amt, req.user.id]);
      const u = await get(`SELECT username, balance FROM users WHERE id = ?`, [req.user.id]);
      const topupObj = { id: "TOP-" + Date.now().toString().slice(-6), userId: req.user.id, username: u.username, channel: `กิ๊ฟโค้ด (${cp.code})`, amount: amt, ref: cp.code, status: "สำเร็จ", dateISO: new Date().toISOString().slice(0, 10), createdAt: new Date().toLocaleString("th-TH") };
      if (!Array.isArray(store.topups)) store.topups = [];
      store.topups.unshift(topupObj);
      await run(`INSERT OR REPLACE INTO settings (key, value) VALUES ('store_state', ?)`, [JSON.stringify(store)]);
      return res.json({ ok: true, amount: amt, newBalance: Number(u.balance), topup: topupObj });
    }
    if (req.user.role !== "admin") return res.status(403).json({ error: "Admin only" });
    if (body.action === "save_store") {
      await run(`INSERT OR REPLACE INTO settings (key, value) VALUES ('store_state', ?)`, [JSON.stringify(body.store)]);
      return res.json({ ok: true });
    }
    if (body.action === "get_admin_store") {
      const row = await get(`SELECT value FROM settings WHERE key = 'store_state'`);
      const users = await all(`SELECT id, username, email, role, balance, banned, created_at FROM users ORDER BY id DESC`);
      return res.json({ store: row ? JSON.parse(row.value) : null, users });
    }
    if (body.action === "update_user") {
      const { targetId, updates } = body;
      if (updates.balance !== undefined) await run(`UPDATE users SET balance = ? WHERE id = ?`, [updates.balance, targetId]);
      if (updates.role !== undefined) await run(`UPDATE users SET role = ? WHERE id = ?`, [updates.role, targetId]);
      if (updates.banned !== undefined) await run(`UPDATE users SET banned = ? WHERE id = ?`, [updates.banned ? 1 : 0, targetId]);
      return res.json({ ok: true });
    }
    res.status(400).json({ error: "Bad Request" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/buy-product", authMiddleware, async (req, res) => {
  try {
    const { productId, qty = 1, couponCode } = req.body || {};
    const count = Math.max(1, Math.min(50, parseInt(qty, 10) || 1));
    const row = await get(`SELECT value FROM settings WHERE key = 'store_state'`);
    const store = row ? JSON.parse(row.value) : null;
    if (!store) return res.status(404).json({ error: "ยังไม่มีข้อมูลร้านค้า" });
    const product = (store.products || []).find(p => p.id === productId);
    if (!product || !Array.isArray(product.stock) || product.stock.length < count) {
      return res.status(400).json({ error: "สต็อกสินค้าไม่เพียงพอ" });
    }
    let subtotal = Number(product.price) * count;
    let discount = 0;
    if (couponCode) {
      const cp = (store.coupons || []).find(c => c.code.toUpperCase() === couponCode.trim().toUpperCase() && c.active && c.type !== "redeem_topup" && c.used < c.maxUses);
      if (cp) {
        discount = cp.type === "discount_percent" ? Math.round(subtotal * (Number(cp.value) / 100)) : Math.min(subtotal, Number(cp.value));
        cp.used += 1;
      }
    }
    const afterDiscount = Math.max(0, subtotal - discount);
    const fee = store.settings?.feeEnabled ? Math.round(afterDiscount * ((store.settings?.feePercent || 0) / 100)) : 0;
    const total = afterDiscount + fee;

    const u = await get(`SELECT username, balance, banned FROM users WHERE id = ?`, [req.user.id]);
    if (!u || u.banned) return res.status(403).json({ error: "บัญชีถูกระงับ" });
    if (Number(u.balance) < total) return res.status(400).json({ error: "ยอดเงินคงเหลือไม่เพียงพอ" });

    const newBalance = Number(u.balance) - total;
    const items = product.stock.splice(0, count);
    store.soldCount = (store.soldCount || 0) + count;
    const orderCode = "ORD-" + Date.now().toString().slice(-6);
    const orderObj = { id: orderCode, userId: req.user.id, username: u.username, productId: product.id, productName: product.name, qty: count, total, items, dateISO: new Date().toISOString().slice(0, 10), createdAt: new Date().toLocaleString("th-TH") };
    if (!Array.isArray(store.orders)) store.orders = [];
    store.orders.unshift(orderObj);

    await run(`UPDATE users SET balance = ? WHERE id = ?`, [newBalance, req.user.id]);
    await run(`INSERT OR REPLACE INTO settings (key, value) VALUES ('store_state', ?)`, [JSON.stringify(store)]);
    res.json({ ok: true, orderCode, total, items, newBalance, order: orderObj });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// Auto-save endpoint for all customer actions (reviews, tickets, checkin, gacha, pending slip)
app.post("/api/customer-action", authMiddleware, async (req, res) => {
  try {
    const { action, payload } = req.body || {};
    const row = await get(`SELECT value FROM settings WHERE key = 'store_state'`);
    const store = row ? JSON.parse(row.value) : {};
    const u = await get(`SELECT id, username, balance FROM users WHERE id = ?`, [req.user.id]);
    if (!u) return res.status(404).json({ error: "User not found" });

    if (action === "review" && payload) {
      if (!Array.isArray(store.reviews)) store.reviews = [];
      store.reviews.unshift({ ...payload, username: u.username });
    } else if (action === "ticket" && payload) {
      if (!Array.isArray(store.tickets)) store.tickets = [];
      store.tickets.unshift({ ...payload, userId: u.id, username: u.username });
    } else if (action === "slip_submit" && payload) {
      if (!Array.isArray(store.topups)) store.topups = [];
      store.topups.unshift({ ...payload, userId: u.id, username: u.username });
    } else if (action === "balance_sync" && typeof payload?.balance === "number") {
      await run(`UPDATE users SET balance = ? WHERE id = ?`, [Math.max(0, payload.balance), u.id]);
    }

    await run(`INSERT OR REPLACE INTO settings (key, value) VALUES ('store_state', ?)`, [JSON.stringify(store)]);
    res.json({ ok: true, savedAt: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// Bank Slip & TrueMoney Auto-Verify Routes (works with SlipOK / TrueMoney API env vars, or falls back cleanly to free Admin 1-Click Approval)
app.post("/api/verify-slip", authMiddleware, async (req, res) => {
  try {
    const { qrPayload, imageBase64 } = req.body || {};
    if (!process.env.SLIPOK_API_URL || !process.env.SLIPOK_API_KEY) {
      return res.status(503).json({ error: "SLIPOK_NOT_CONFIGURED" });
    }
    const r = await fetch(process.env.SLIPOK_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-authorization": process.env.SLIPOK_API_KEY },
      body: JSON.stringify({ data: qrPayload, files: imageBase64, log: true })
    });
    const result = await r.json();
    if (!result.success || !result.data) return res.status(400).json({ error: result.message || "สลิปไม่ถูกต้อง" });
    const amount = Number(result.data.amount || 0);
    const transRef = String(result.data.transRef || "");
    if (!transRef || amount <= 0) return res.status(400).json({ error: "ไม่พบยอดเงินในสลิป" });

    await run(`UPDATE users SET balance = balance + ? WHERE id = ?`, [amount, req.user.id]);
    const u = await get(`SELECT balance FROM users WHERE id = ?`, [req.user.id]);
    res.json({ ok: true, amount, newBalance: Number(u.balance), transRef });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/verify-truemoney", authMiddleware, async (req, res) => {
  try {
    const { voucherUrl } = req.body || {};
    const match = String(voucherUrl || "").match(/v=([a-zA-Z0-9]{18,40})/);
    if (!match) return res.status(400).json({ error: "รูปแบบลิงก์ซองอั่งเปาไม่ถูกต้อง" });
    if (!process.env.TRUEMONEY_API_URL || !process.env.TRUEMONEY_PHONE) {
      return res.status(503).json({ error: "TRUEMONEY_NOT_CONFIGURED" });
    }
    const r = await fetch(process.env.TRUEMONEY_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.TRUEMONEY_API_KEY || ""}` },
      body: JSON.stringify({ voucher: match[1], phone: process.env.TRUEMONEY_PHONE })
    });
    const data = await r.json();
    const amount = Number(data.amount || 0);
    if (!data.success || amount <= 0) return res.status(400).json({ error: data.message || "รับซองไม่สำเร็จ" });

    await run(`UPDATE users SET balance = balance + ? WHERE id = ?`, [amount, req.user.id]);
    const u = await get(`SELECT balance FROM users WHERE id = ?`, [req.user.id]);
    res.json({ ok: true, amount, newBalance: Number(u.balance) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

initDB().then(() => {
  app.listen(PORT, "0.0.0.0", () => console.log(`GAMEHUB 24/7 Server running on port ${PORT}`));
});
