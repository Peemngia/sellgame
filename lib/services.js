"use strict";
// Core business logic. Everything that touches money runs inside tx() so it is atomic.
const crypto = require("crypto");
const { q, tx, getSite, audit } = require("./db");
const { encrypt, decrypt, fingerprint, signJWT } = require("./auth");
const { bad, notFound, round2, randCode, maskName, int, num, str } = require("./util");
const ev = require("./events");

const today = () => new Date().toISOString().slice(0, 10);

// ---------- wallet ----------
function creditWallet(userId, amount, type, ref = "", note = "") {
  amount = round2(amount);
  const u = q.get("SELECT balance FROM users WHERE id=?", userId);
  if (!u) throw notFound("ไม่พบผู้ใช้");
  const after = round2(u.balance + amount);
  if (after < 0) throw bad("ยอดเงินคงเหลือไม่เพียงพอ");
  q.run("UPDATE users SET balance=? WHERE id=?", after, userId);
  q.run("INSERT INTO ledger(user_id,type,amount,balance_after,ref,note) VALUES(?,?,?,?,?,?)", userId, type, amount, after, ref, note);
  return after;
}

// ---------- tiers ----------
function tierFor(totalSpent) {
  const tiers = [...getSite().loyalty.tiers].sort((a, b) => a.min - b.min);
  let cur = tiers[0], next = null;
  for (let i = 0; i < tiers.length; i++) if (totalSpent >= tiers[i].min) { cur = tiers[i]; next = tiers[i + 1] || null; }
  return { ...cur, next: next ? { name: next.name, min: next.min, remaining: round2(next.min - totalSpent) } : null };
}

// ---------- pricing ----------
function effectivePrice(p) {
  if (p.sale_price != null && p.sale_price > 0 && p.sale_price < p.price && (!p.sale_ends_at || new Date(p.sale_ends_at) > new Date())) return p.sale_price;
  return p.price;
}
function onSale(p) { return effectivePrice(p) < p.price; }

function stockCount(productId) {
  return q.get("SELECT COUNT(*) c FROM product_stocks WHERE product_id=? AND status='available'", productId).c;
}

function publicProduct(p) {
  const rating = q.get("SELECT COUNT(*) n, AVG(rating) avg FROM reviews WHERE product_id=? AND hidden=0", p.id);
  return {
    id: p.id, categoryId: p.category_id, name: p.name, price: p.price, finalPrice: effectivePrice(p),
    onSale: onSale(p), saleEndsAt: onSale(p) ? p.sale_ends_at : null,
    image: p.image, description: p.description, details: p.details, tags: p.tags ? p.tags.split(",").map((s) => s.trim()).filter(Boolean) : [],
    featured: !!p.featured, stock: stockCount(p.id), maxQty: p.max_qty, warrantyHours: p.warranty_hours,
    sold: p.sold_count, views: p.views, rating: rating.n ? Math.round(rating.avg * 10) / 10 : null, reviewCount: rating.n, createdAt: p.created_at,
  };
}

// ---------- coupons ----------
function evaluateCoupon(code, userId, lines, subtotalAfterTier) {
  const c = q.get("SELECT * FROM coupons WHERE code=?", code);
  if (!c || !c.active || c.type === "topup_gift") throw bad("โค้ดส่วนลดไม่ถูกต้อง");
  if (c.user_id && c.user_id !== userId) throw bad("โค้ดนี้ไม่ใช่ของคุณ");
  if (c.expires_at && new Date(c.expires_at) < new Date()) throw bad("โค้ดส่วนลดหมดอายุแล้ว");
  if (c.used >= c.max_uses) throw bad("โค้ดส่วนลดถูกใช้ครบสิทธิ์แล้ว");
  const mine = q.get("SELECT COUNT(*) n FROM coupon_uses WHERE coupon_id=? AND user_id=?", c.id, userId).n;
  if (mine >= c.per_user) throw bad("คุณใช้โค้ดนี้ครบสิทธิ์แล้ว");
  const eligible = lines.filter((l) => (!c.product_id || l.product.id === c.product_id) && (!c.category_id || l.product.category_id === c.category_id));
  if (!eligible.length) throw bad("โค้ดนี้ใช้ไม่ได้กับสินค้าในตะกร้า");
  if (subtotalAfterTier < c.min_spend) throw bad(`ต้องซื้อขั้นต่ำ ฿${c.min_spend} จึงจะใช้โค้ดนี้ได้`);
  const base = eligible.reduce((s, l) => s + l.unit * l.qty, 0);
  let d = c.type === "percent" ? base * (c.value / 100) : c.value;
  if (c.max_discount) d = Math.min(d, c.max_discount);
  d = round2(Math.min(d, subtotalAfterTier));
  return { coupon: c, discount: d };
}

function buildLines(items) {
  if (!Array.isArray(items) || !items.length) throw bad("ตะกร้าสินค้าว่างเปล่า");
  const merged = new Map();
  for (const it of items) {
    const pid = int(it.productId, 0), qty = int(it.qty, 1, 1, 100);
    if (!pid) throw bad("รายการสินค้าไม่ถูกต้อง");
    merged.set(pid, (merged.get(pid) || 0) + qty);
  }
  const lines = [];
  for (const [pid, qty] of merged) {
    const p = q.get("SELECT * FROM products WHERE id=?", pid);
    if (!p || !p.active) throw bad("มีสินค้าในตะกร้าที่ไม่มีจำหน่ายแล้ว");
    if (qty > p.max_qty) throw bad(`"${p.name}" ซื้อได้สูงสุด ${p.max_qty} ชิ้นต่อครั้ง`);
    const have = stockCount(pid);
    if (have < qty) throw bad(`"${p.name}" มีสต็อกไม่เพียงพอ (เหลือ ${have} ชิ้น)`);
    lines.push({ product: p, qty, unit: effectivePrice(p) });
  }
  return lines;
}

function quote(userId, items, couponCode) {
  const user = q.get("SELECT * FROM users WHERE id=?", userId);
  const site = getSite();
  const lines = buildLines(items);
  const subtotal = round2(lines.reduce((s, l) => s + l.unit * l.qty, 0));
  const tier = tierFor(user.total_spent);
  const tierDiscount = round2(subtotal * (tier.discount / 100));
  const afterTier = round2(subtotal - tierDiscount);
  let discount = 0, coupon = null;
  if (couponCode) {
    const r = evaluateCoupon(str(couponCode, 40), userId, lines, afterTier);
    discount = r.discount; coupon = r.coupon;
  }
  const afterDiscount = round2(afterTier - discount);
  const fee = site.fee.enabled ? round2(afterDiscount * (site.fee.percent / 100)) : 0;
  return { user, lines, subtotal, tier, tierDiscount, discount, coupon, fee, total: round2(afterDiscount + fee) };
}

// ---------- checkout (atomic) ----------
function checkout(userId, items, couponCode) {
  const site = getSite();
  const result = tx(() => {
    const user0 = q.get("SELECT banned FROM users WHERE id=?", userId);
    if (!user0 || user0.banned) throw bad("บัญชีถูกระงับการใช้งาน");
    const qt = quote(userId, items, couponCode);
    if (qt.user.balance < qt.total) throw bad(`ยอดเงินไม่เพียงพอ ต้องการ ฿${qt.total} แต่มี ฿${qt.user.balance}`, { need: qt.total, have: qt.user.balance });
    const code = randCode("ORD", 8);
    const pts = Math.floor(qt.total * (site.loyalty.cashbackPercent / 100));
    const order = q.run(
      "INSERT INTO orders(code,user_id,subtotal,tier_discount,discount,fee,total,coupon_code,points_earned) VALUES(?,?,?,?,?,?,?,?,?)",
      code, userId, qt.subtotal, qt.tierDiscount, qt.discount, qt.fee, qt.total, qt.coupon ? qt.coupon.code : null, pts
    );
    const delivered = [];
    for (const l of qt.lines) {
      const rows = q.all("SELECT id, secret_enc FROM product_stocks WHERE product_id=? AND status='available' ORDER BY id LIMIT ?", l.product.id, l.qty);
      if (rows.length < l.qty) throw bad(`"${l.product.name}" สต็อกไม่เพียงพอ`);
      for (const r of rows) {
        const u = q.run("UPDATE product_stocks SET status='sold', sold_to=?, order_id=?, sold_at=datetime('now') WHERE id=? AND status='available'", userId, order.id, r.id);
        if (u.changes !== 1) throw bad("สินค้าถูกซื้อไปก่อนหน้า กรุณาลองใหม่");
        q.run("INSERT INTO order_items(order_id,product_id,product_name,unit_price,cost,stock_id) VALUES(?,?,?,?,?,?)", order.id, l.product.id, l.product.name, l.unit, l.product.cost, r.id);
        delivered.push({ productId: l.product.id, name: l.product.name, secret: decrypt(r.secret_enc) });
      }
      q.run("UPDATE products SET sold_count=sold_count+? WHERE id=?", l.qty, l.product.id);
    }
    const bal = creditWallet(userId, -qt.total, "purchase", code, `ซื้อสินค้า ${qt.lines.length} รายการ`);
    q.run("UPDATE users SET total_spent=total_spent+?, points=points+? WHERE id=?", qt.total, pts, userId);
    if (qt.coupon) {
      q.run("UPDATE coupons SET used=used+1 WHERE id=?", qt.coupon.id);
      q.run("INSERT INTO coupon_uses(coupon_id,user_id,order_id) VALUES(?,?,?)", qt.coupon.id, userId, order.id);
    }
    // referral reward on referee's first qualifying order
    let referralPaid = null;
    const u = q.get("SELECT referred_by, referral_rewarded, username FROM users WHERE id=?", userId);
    if (site.features.referral && u.referred_by && !u.referral_rewarded && qt.total >= site.referral.minOrder) {
      q.run("UPDATE users SET referral_rewarded=1 WHERE id=?", userId);
      creditWallet(u.referred_by, site.referral.bonus, "referral", code, `โบนัสแนะนำเพื่อน ${u.username}`);
      referralPaid = { to: u.referred_by, amount: site.referral.bonus, friend: u.username };
    }
    return { code, qt, delivered, newBalance: bal, points: pts, referralPaid, username: u.username };
  });

  // side effects after commit
  const { qt, delivered } = result;
  ev.notify(userId, "สั่งซื้อสำเร็จ", `คำสั่งซื้อ ${result.code} ยอด ฿${qt.total}`, "order", "/orders");
  if (result.referralPaid) ev.notify(result.referralPaid.to, "ได้รับโบนัสแนะนำเพื่อน", `เพื่อน ${result.referralPaid.friend} ซื้อครั้งแรก ได้รับ ฿${result.referralPaid.amount}`, "wallet", "/wallet");
  if (site.features.liveToast) ev.emitPublic("purchase", { user: maskName(result.username), product: qt.lines[0].product.name, more: qt.lines.length - 1 });
  ev.emitStaff("admin_event", { kind: "order", text: `ออเดอร์ใหม่ ${result.code} ฿${qt.total} โดย ${result.username}` });
  ev.alertAdmin("purchase", "🛒 ออเดอร์ใหม่", [`รหัส: ${result.code}`, `ลูกค้า: ${result.username}`, `ยอด: ฿${qt.total}`, ...qt.lines.map((l) => `• ${l.product.name} x${l.qty}`)], 0x22c55e);
  for (const l of qt.lines) checkLowStock(l.product.id);
  return {
    orderCode: result.code, total: qt.total, subtotal: qt.subtotal, tierDiscount: qt.tierDiscount, discount: qt.discount, fee: qt.fee,
    newBalance: result.newBalance, pointsEarned: result.points, items: delivered,
  };
}

function checkLowStock(productId) {
  const p = q.get("SELECT id,name,low_stock FROM products WHERE id=?", productId);
  if (!p) return;
  const n = stockCount(productId);
  if (n <= p.low_stock) {
    ev.emitStaff("admin_event", { kind: "stock", text: `สต็อก "${p.name}" เหลือ ${n} ชิ้น` });
    ev.alertAdmin("lowStock", n === 0 ? "❌ สินค้าหมดสต็อก" : "⚠️ สต็อกใกล้หมด", [`${p.name}`, `คงเหลือ: ${n} ชิ้น`], n === 0 ? 0xef4444 : 0xf59e0b);
  }
}

// ---------- stock ----------
function addStock(productId, lines) {
  const p = q.get("SELECT id,name FROM products WHERE id=?", productId);
  if (!p) throw notFound("ไม่พบสินค้า");
  const seen = new Set();
  let added = 0, dup = 0;
  const had = stockCount(productId);
  tx(() => {
    for (let raw of lines) {
      raw = String(raw).replace(/\r/g, "").trim();
      if (!raw) continue;
      if (raw.length > 2000) continue;
      const fp = fingerprint(raw);
      if (seen.has(fp)) { dup++; continue; }
      seen.add(fp);
      try {
        q.run("INSERT INTO product_stocks(product_id,secret_enc,fp) VALUES(?,?,?)", productId, encrypt(raw), fp);
        added++;
      } catch (e) {
        if (/UNIQUE/.test(e.message)) dup++; else throw e;
      }
    }
  });
  if (had === 0 && added > 0) restockNotify(productId, p.name);
  return { added, duplicates: dup, total: stockCount(productId) };
}
function restockNotify(productId, name) {
  const subs = q.all("SELECT user_id FROM restock_subs WHERE product_id=?", productId);
  for (const s of subs) ev.notify(s.user_id, "สินค้ากลับมามีของแล้ว!", `"${name}" เติมสต็อกแล้ว รีบสั่งซื้อก่อนหมด`, "restock", `/product/${productId}`);
  q.run("DELETE FROM restock_subs WHERE product_id=?", productId);
}

// Trust-based instant approval for slips when no verification API is configured. NOT proof of payment:
// limits the shop's exposure to small amounts from customers who already have approved top-ups.
function trustAutoApprove(userId, amount, risk, qrOk = false) {
  const t = getSite().bank.trust || {};
  if (!t.enabled) return false;
  if (t.requireQr !== false && !qrOk) return false;                         // needs a structurally valid slip QR (CRC ok)
  if (amount > (Number(t.maxAmount) || 0)) return false;
  if ((risk?.score || 0) > (Number(t.maxRisk) || 0)) return false;
  const u = q.get("SELECT created_at FROM users WHERE id=?", userId);
  const ok = q.get("SELECT COUNT(*) n FROM topups WHERE user_id=? AND status='approved' AND (verified_by IS NULL OR verified_by NOT LIKE 'auto:trust')", userId).n;
  if (ok < (Number(t.minApproved) || 0)) return false;                       // needs a history of admin/bank-verified top-ups
  const today = q.get("SELECT COALESCE(SUM(amount),0) s FROM topups WHERE user_id=? AND verified_by='auto:trust' AND created_at >= datetime('now','-1 day')", userId).s;
  if (today + amount > (Number(t.dailyCap) || 0)) return false;
  const all = q.get("SELECT COALESCE(SUM(amount),0) s FROM topups WHERE verified_by='auto:trust' AND created_at >= datetime('now','-1 day')").s;
  if (all + amount > (Number(t.globalDailyCap) || 0)) return false;           // shop-wide ceiling: caps total exposure to fake slips
  return !!u;
}

// ---------- top-ups ----------
// Signed, expiring links so the shop owner can approve/reject a top-up straight from the Discord/Telegram alert (no login).
const baseUrl = () => String(process.env.PUBLIC_URL || getSite().siteUrl || "").replace(/\/+$/, "");
function reviewLinks(t) {
  const base = baseUrl(); if (!base) return null;
  const tok = signJWT({ k: "tpa", id: t.id }, 24 * 3600);
  return { page: `${base}/api/topup-review?t=${tok}`, slip: t.slip_path ? `${base}/api/topup-review/slip?t=${tok}` : null };
}
function createTopup({ userId, channel, amount, ref = "", slipPath = null, slipHash = null, status = "pending", verifiedBy = null, risk = null, note = "" }) {
  amount = round2(amount);
  if (!(amount > 0)) throw bad("จำนวนเงินไม่ถูกต้อง");
  const code = randCode("TOP", 8);
  let r;
  try {
    r = q.run("INSERT INTO topups(code,user_id,channel,amount,ref,slip_path,slip_hash,status,verified_by,risk_score,risk_notes,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      code, userId, channel, amount, ref || null, slipPath, slipHash, "pending", verifiedBy, risk?.score || 0, risk?.notes || "", note);
  } catch (e) {
    if (/UNIQUE/.test(e.message)) throw bad("สลิป/รหัสอ้างอิงนี้ถูกใช้งานไปแล้ว");
    throw e;
  }
  if (status === "approved") return approveTopup(r.id, verifiedBy || "auto");
  const u = q.get("SELECT username FROM users WHERE id=?", userId);
  ev.emitStaff("admin_event", { kind: "topup", text: `มีรายการเติมเงินรอตรวจ ฿${amount} จาก ${u.username}` });
  const row = q.get("SELECT * FROM topups WHERE id=?", r.id), links = reviewLinks(row);
  ev.alertAdmin("topup", "💳 มีรายการเติมเงินรอตรวจสอบ", [`ลูกค้า: ${u.username}`, `ช่องทาง: ${channel}`, `ยอด: ฿${amount}`, risk?.score ? `ความเสี่ยง: ${risk.score}/100 ${risk.notes}` : "", links ? `👉 [กดเพื่อ อนุมัติ / ปฏิเสธ](${links.page})` : "(ตั้ง \"ที่อยู่เว็บ\" ในหน้าตั้งค่า เพื่อให้มีปุ่มอนุมัติในแชท)"].filter(Boolean), 0xf59e0b, links ? { url: links.page, image: links.slip } : {});
  return q.get("SELECT * FROM topups WHERE id=?", r.id);
}

function approveTopup(id, by = "admin", amountOverride = null) {
  const t = tx(() => {
    const t = q.get("SELECT * FROM topups WHERE id=?", id);
    if (!t) throw notFound("ไม่พบรายการเติมเงิน");
    if (t.status !== "pending") throw bad("รายการนี้ถูกดำเนินการไปแล้ว");
    const amount = amountOverride != null ? round2(amountOverride) : t.amount;
    if (!(amount > 0)) throw bad("จำนวนเงินไม่ถูกต้อง");
    q.run("UPDATE topups SET status='approved', amount=?, verified_by=?, decided_at=datetime('now') WHERE id=? AND status='pending'", amount, by, id);
    creditWallet(t.user_id, amount, "topup", t.code, `เติมเงินผ่าน ${t.channel}`);
    return { ...t, amount };
  });
  ev.notify(t.user_id, "เติมเงินสำเร็จ", `ได้รับเครดิต ฿${t.amount}`, "wallet", "/wallet");
  ev.emitUser(t.user_id, "wallet", {});
  ev.alertAdmin("topup", "✅ เติมเงินสำเร็จ", [`รหัส: ${t.code}`, `ยอด: ฿${t.amount}`, `โดย: ${by}`], 0x22c55e);
  return q.get("SELECT * FROM topups WHERE id=?", id);
}
function rejectTopup(id, by, reason = "") {
  const t = q.get("SELECT * FROM topups WHERE id=?", id);
  if (!t) throw notFound("ไม่พบรายการเติมเงิน");
  const r = q.run("UPDATE topups SET status='rejected', verified_by=?, note=?, decided_at=datetime('now') WHERE id=? AND status='pending'", by, reason, id);
  if (!r.changes) throw bad("รายการนี้ถูกดำเนินการไปแล้ว");
  ev.notify(t.user_id, "รายการเติมเงินไม่ผ่านการตรวจสอบ", reason || "กรุณาติดต่อแอดมิน", "wallet", "/wallet");
  return q.get("SELECT * FROM topups WHERE id=?", id);
}

// Confirmed-fake slip strikes (admin marks a rejected slip as fake). Two strikes in 90 days block slip uploads.
const strikes = (username) => q.get("SELECT COUNT(*) n FROM security_logs WHERE username=? AND event='fake_slip' AND created_at >= datetime('now','-90 days')", username).n;
// Heuristic risk score used on manual slip review.
function topupRisk(userId, amount, hasRef) {
  let score = 0; const notes = [];
  const u = q.get("SELECT created_at, total_spent FROM users WHERE id=?", userId);
  const ageH = (Date.now() - new Date(u.created_at + "Z").getTime()) / 3600e3;
  if (ageH < 1) { score += 25; notes.push("บัญชีสมัครไม่ถึง 1 ชม."); }
  const pend = q.get("SELECT COUNT(*) n FROM topups WHERE user_id=? AND status='pending'", userId).n;
  if (pend >= 2) { score += 20; notes.push(`มีรายการรอตรวจ ${pend} รายการ`); }
  const rej = q.get("SELECT COUNT(*) n FROM topups WHERE user_id=? AND status='rejected'", userId).n;
  if (rej) { score += Math.min(40, rej * 20); notes.push(`เคยถูกปฏิเสธ ${rej} ครั้ง`); }
  if (amount >= 3000 && u.total_spent < 500) { score += 20; notes.push("ยอดสูงสำหรับลูกค้าใหม่"); }
  if (!hasRef) { score += 10; notes.push("ไม่มีเลขอ้างอิงสลิป"); }
  return { score: Math.min(100, score), notes: notes.join(" · ") };
}

// ---------- orders: refund / replace ----------
function refundOrder(orderId, itemIds, by, reason = "") {
  const out = tx(() => {
    const o = q.get("SELECT * FROM orders WHERE id=?", orderId);
    if (!o) throw notFound("ไม่พบออเดอร์");
    let items = q.all("SELECT * FROM order_items WHERE order_id=? AND refunded=0", orderId);
    if (Array.isArray(itemIds) && itemIds.length) items = items.filter((i) => itemIds.includes(i.id));
    if (!items.length) throw bad("ไม่มีรายการที่คืนเงินได้");
    // pro-rate the order total across its items so discounts are respected
    const unitSum = q.all("SELECT unit_price FROM order_items WHERE order_id=?", orderId).reduce((s, i) => s + i.unit_price, 0) || 1;
    const share = (i) => (i.unit_price / unitSum) * o.total;
    const amount = round2(items.reduce((s, i) => s + share(i), 0));
    for (const i of items) {
      q.run("UPDATE order_items SET refunded=1 WHERE id=?", i.id);
      if (i.stock_id) q.run("UPDATE product_stocks SET status='void' WHERE id=?", i.stock_id);
    }
    creditWallet(o.user_id, amount, "refund", o.code, reason || "คืนเงินออเดอร์");
    q.run("UPDATE users SET total_spent=MAX(0,total_spent-?) WHERE id=?", amount, o.user_id);
    const left = q.get("SELECT COUNT(*) n FROM order_items WHERE order_id=? AND refunded=0", orderId).n;
    q.run("UPDATE orders SET refunded=refunded+?, status=? WHERE id=?", amount, left ? "partial" : "refunded", orderId);
    return { amount, order: o };
  });
  ev.notify(out.order.user_id, "ได้รับเงินคืน", `ออเดอร์ ${out.order.code} คืนเครดิต ฿${out.amount}`, "wallet", "/wallet");
  return out;
}

function replaceItem(itemId, by) {
  const out = tx(() => {
    const it = q.get("SELECT * FROM order_items WHERE id=?", itemId);
    if (!it) throw notFound("ไม่พบรายการสินค้า");
    if (it.refunded) throw bad("รายการนี้ถูกคืนเงินไปแล้ว");
    const o = q.get("SELECT * FROM orders WHERE id=?", it.order_id);
    const s = q.get("SELECT id, secret_enc FROM product_stocks WHERE product_id=? AND status='available' ORDER BY id LIMIT 1", it.product_id);
    if (!s) throw bad("สินค้านี้ไม่มีสต็อกสำหรับเปลี่ยนให้ กรุณาเติมสต็อกหรือคืนเงินแทน");
    q.run("UPDATE product_stocks SET status='sold', sold_to=?, order_id=?, sold_at=datetime('now') WHERE id=?", o.user_id, o.id, s.id);
    if (it.stock_id) q.run("UPDATE product_stocks SET status='void' WHERE id=?", it.stock_id);
    q.run("UPDATE order_items SET stock_id=?, replaced_of=? WHERE id=?", s.id, it.stock_id, itemId);
    return { order: o, name: it.product_name, secret: decrypt(s.secret_enc), productId: it.product_id };
  });
  ev.notify(out.order.user_id, "เปลี่ยนสินค้าให้แล้ว", `ออเดอร์ ${out.order.code}: "${out.name}" ได้รับรหัสใหม่ ดูได้ในประวัติการสั่งซื้อ`, "order", "/orders");
  checkLowStock(out.productId);
  return out;
}

// ---------- check-in & gacha ----------
function dailyCheckin(userId) {
  const site = getSite();
  if (!site.features.checkin) throw bad("ปิดระบบเช็คอินรายวัน");
  return tx(() => {
    const u = q.get("SELECT * FROM users WHERE id=?", userId);
    const t = today();
    if (u.last_checkin === t) throw bad("วันนี้คุณเช็คอินไปแล้ว");
    const yesterday = new Date(Date.now() - 86400e3).toISOString().slice(0, 10);
    const streak = u.last_checkin === yesterday ? (u.checkin_streak % site.checkin.streakDays) + 1 : 1;
    let reward = site.checkin.reward, bonus = 0;
    if (streak === site.checkin.streakDays) { bonus = site.checkin.streakBonus; reward += bonus; }
    q.run("UPDATE users SET last_checkin=?, checkin_streak=? WHERE id=?", t, streak, userId);
    const balance = creditWallet(userId, reward, "checkin", "", `เช็คอินวันที่ ${streak}${bonus ? " (โบนัสครบรอบ)" : ""}`);
    return { reward, bonus, streak, balance };
  });
}

function gachaState(userId) {
  const site = getSite();
  const freeUsed = q.get("SELECT COUNT(*) n FROM gacha_spins WHERE user_id=? AND cost=0 AND date(created_at)=date('now')", userId).n;
  return { price: site.gacha.price, freeAvailable: !!site.gacha.freeDaily && !freeUsed };
}
function spinGacha(userId) {
  const site = getSite();
  if (!site.features.gacha) throw bad("ปิดระบบสุ่มรางวัล");
  const res = tx(() => {
    const rewards = q.all("SELECT * FROM gacha_rewards WHERE active=1 AND chance>0");
    if (!rewards.length) throw bad("ยังไม่มีรางวัลในระบบ");
    const st = gachaState(userId);
    const cost = st.freeAvailable ? 0 : st.price;
    if (cost > 0) creditWallet(userId, -cost, "gacha", "", "ค่าสุ่มรางวัล");
    const total = rewards.reduce((s, r) => s + r.chance, 0);
    let roll = (crypto.randomInt(1, 1_000_001) / 1_000_000) * total, pick = rewards[rewards.length - 1];
    for (const r of rewards) { roll -= r.chance; if (roll <= 0) { pick = r; break; } }
    let extra = null;
    if (pick.type === "credit") creditWallet(userId, pick.value, "gacha_win", "", pick.label);
    else if (pick.type === "points") q.run("UPDATE users SET points=points+? WHERE id=?", Math.floor(pick.value), userId);
    else if (pick.type === "coupon") {
      const code = randCode("LUCKY", 6);
      q.run("INSERT INTO coupons(code,type,value,max_uses,per_user,user_id,expires_at,note) VALUES(?,?,?,?,?,?,?,?)",
        code, "percent", pick.value, 1, 1, userId, new Date(Date.now() + 14 * 86400e3).toISOString(), "รางวัลจากการสุ่ม");
      extra = { couponCode: code };
    }
    q.run("INSERT INTO gacha_spins(user_id,reward_id,label,cost) VALUES(?,?,?,?)", userId, pick.id, pick.label, cost);
    const u = q.get("SELECT balance, points FROM users WHERE id=?", userId);
    return { reward: { id: pick.id, label: pick.label, type: pick.type, value: pick.value }, cost, balance: u.balance, points: u.points, ...extra };
  });
  if (res.reward.value >= 200 && res.reward.type === "credit") ev.emitPublic("purchase", { user: "ระบบสุ่ม", product: `มีผู้โชคดีได้ ${res.reward.label}!`, more: 0 });
  return res;
}

function redeemPoints(userId, points) {
  points = int(points, 0, 0, 1e7);
  if (points < 10) throw bad("แลกขั้นต่ำ 10 แต้ม");
  return tx(() => {
    const u = q.get("SELECT points FROM users WHERE id=?", userId);
    if (u.points < points) throw bad("แต้มไม่เพียงพอ");
    q.run("UPDATE users SET points=points-? WHERE id=?", points, userId);
    const balance = creditWallet(userId, points, "points_redeem", "", `แลกแต้ม ${points} แต้ม`);
    return { balance, points: u.points - points };
  });
}

function redeemGiftCode(userId, code) {
  code = str(code, 40);
  const res = tx(() => {
    const c = q.get("SELECT * FROM coupons WHERE code=?", code);
    if (!c || c.type !== "topup_gift" || !c.active) throw bad("กิ๊ฟโค้ดไม่ถูกต้อง");
    if (c.expires_at && new Date(c.expires_at) < new Date()) throw bad("กิ๊ฟโค้ดหมดอายุแล้ว");
    if (c.user_id && c.user_id !== userId) throw bad("กิ๊ฟโค้ดนี้ไม่ใช่ของคุณ");
    if (c.used >= c.max_uses) throw bad("กิ๊ฟโค้ดถูกใช้ครบแล้ว");
    if (q.get("SELECT 1 x FROM coupon_uses WHERE coupon_id=? AND user_id=?", c.id, userId)) throw bad("คุณเคยใช้กิ๊ฟโค้ดนี้แล้ว");
    q.run("UPDATE coupons SET used=used+1 WHERE id=?", c.id);
    q.run("INSERT INTO coupon_uses(coupon_id,user_id) VALUES(?,?)", c.id, userId);
    const t = q.run("INSERT INTO topups(code,user_id,channel,amount,ref,status,verified_by,decided_at) VALUES(?,?,?,?,?,?,?,datetime('now'))",
      randCode("TOP", 8), userId, "giftcode", c.value, c.code + ":" + userId, "approved", "auto");
    const balance = creditWallet(userId, c.value, "giftcode", c.code, `กิ๊ฟโค้ด ${c.code}`);
    return { amount: c.value, balance, topupId: t.id };
  });
  ev.notify(userId, "แลกกิ๊ฟโค้ดสำเร็จ", `ได้รับเครดิต ฿${res.amount}`, "wallet", "/wallet");
  return res;
}

// ---------- reviews ----------
function addReview(userId, productId, rating, comment) {
  rating = int(rating, 0, 0, 5);
  if (rating < 1) throw bad("กรุณาให้คะแนน 1-5 ดาว");
  const bought = q.get(`SELECT 1 x FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.user_id=? AND oi.product_id=? AND oi.refunded=0 LIMIT 1`, userId, productId);
  if (!bought) throw bad("รีวิวได้เฉพาะสินค้าที่เคยซื้อเท่านั้น");
  q.run(`INSERT INTO reviews(product_id,user_id,rating,comment) VALUES(?,?,?,?)
         ON CONFLICT(product_id,user_id) DO UPDATE SET rating=excluded.rating, comment=excluded.comment, hidden=0`, productId, userId, rating, str(comment, 600));
}

// ---------- referral / codes ----------
function genReferralCode() {
  for (let i = 0; i < 10; i++) {
    const c = crypto.randomBytes(4).toString("hex").toUpperCase();
    if (!q.get("SELECT 1 x FROM users WHERE referral_code=?", c)) return c;
  }
  return crypto.randomBytes(6).toString("hex").toUpperCase();
}

function userPublic(u) {
  const tier = tierFor(u.total_spent);
  return {
    id: u.id, username: u.username, email: u.email, role: u.role, balance: u.balance, points: u.points,
    totalSpent: u.total_spent, tier, referralCode: u.referral_code, totpEnabled: !!u.totp_enabled,
    lastCheckin: u.last_checkin, streak: u.checkin_streak, mustChangePw: !!u.must_change_pw, createdAt: u.created_at,
  };
}

// ---------- auto-match top-up (free alternative to slip verification) ----------
// Customer gets a QR with a unique satang amount (e.g. 100.37). The shop owner's phone forwards the bank's
// "money received" SMS/notification to /api/webhook/bank; we match the exact amount and credit automatically.
const AUTO = "promptpay_auto";
const autoMinutes = () => Math.max(5, Math.min(240, Number(getSite().bank.autoMinutes) || 30));
function createAutoTopup(userId, base) {
  base = Math.floor(round2(base));
  if (!(base >= 1)) throw bad("จำนวนเงินไม่ถูกต้อง");
  const win = `-${autoMinutes()} minutes`;
  const live = q.all("SELECT * FROM topups WHERE channel=? AND status='pending' AND created_at >= datetime('now', ?)", AUTO, win);
  const mine = live.find((t) => t.user_id === userId && Math.floor(t.amount) === base);
  if (mine) return mine;                                    // reuse the user's open QR for same amount
  const used = new Set(live.map((t) => Math.round(t.amount * 100)));
  const free = [];
  for (let s = 1; s <= 99; s++) if (!used.has(base * 100 + s)) free.push(s);
  if (!free.length) throw bad("มีผู้เติมยอดนี้พร้อมกันมากเกินไป กรุณาลองยอดอื่นหรือรอสักครู่");
  const satang = free[crypto.randomInt(free.length)];
  const amount = round2(base + satang / 100);
  const code = randCode("TOP", 8);
  const r = q.run("INSERT INTO topups(code,user_id,channel,amount,status,risk_score,risk_notes) VALUES(?,?,?,?,?,0,'')", code, userId, AUTO, amount, "pending");
  return q.get("SELECT * FROM topups WHERE id=?", r.id);
}
const autoExpiresAt = (t) => new Date(new Date(t.created_at.replace(" ", "T") + "Z").getTime() + autoMinutes() * 60e3).toISOString();

// Parse a Thai/English bank "incoming transfer" message. Returns the amount, or null if it is not an incoming credit.
function parseBankText(text) {
  let t = String(text || "").replace(/\s+/g, " ");
  const incoming = /(เงินเข้า|รับโอน|รับเงิน|โอนเข้า|เข้าบัญชี|ฝากเงิน|เงินโอนเข้า|received|deposit|credited|incoming|\bcr\b)/i;
  const outgoing = /(โอนออก|โอนเงินไปยัง|โอนไปยัง|ถอน|จ่ายเงิน|ชำระ|หักบัญชี|เงินออก|withdraw|debit|payment to|sent to|\bdr\b)/i;
  if (!incoming.test(t) || outgoing.test(t)) return null;
  t = t.replace(/(ยอด)?คงเหลือ[^\d]{0,12}[\d,]+(\.\d+)?/g, " ").replace(/balance[^\d]{0,12}[\d,]+(\.\d+)?/gi, " ").replace(/\d{1,2}[\/:]\d{2}([\/:]\d{2,4})?/g, " ");
  const withUnit = t.match(/([\d,]+\.\d{2})\s*(บาท|฿|THB|baht)/i) || t.match(/(?:บาท|฿|THB)\s*([\d,]+\.\d{2})/i);
  const any = withUnit || t.match(/([\d,]+\.\d{2})/);
  if (!any) return null;
  const v = round2(Number(any[1].replace(/,/g, "")));
  return v > 0 ? v : null;
}
function handleBankEvent(text) {
  text = String(text || "").slice(0, 600);
  const hash = crypto.createHash("sha256").update(text.trim()).digest("hex");
  if (q.get("SELECT 1 x FROM bank_events WHERE hash=? AND created_at >= datetime('now','-2 minutes')", hash)) {
    q.run("INSERT INTO bank_events(hash,text,status,note) VALUES(?,?,?,?)", hash, text, "duplicate", "ข้อความซ้ำภายใน 2 นาที");
    return { status: "duplicate" };
  }
  const amount = parseBankText(text);
  if (amount == null) { q.run("INSERT INTO bank_events(hash,text,status,note) VALUES(?,?,?,?)", hash, text, "ignored", "ไม่ใช่ข้อความเงินเข้า"); return { status: "ignored" }; }
  const win = `-${autoMinutes()} minutes`;
  const cands = q.all("SELECT * FROM topups WHERE channel=? AND status='pending' AND ABS(amount-?)<0.001 AND created_at >= datetime('now', ?)", AUTO, amount, win);
  if (cands.length !== 1) {
    const note = cands.length ? "พบรายการยอดซ้ำหลายรายการ ให้แอดมินตรวจ" : "ไม่พบรายการเติมเงินที่ตรงยอด";
    q.run("INSERT INTO bank_events(hash,text,amount,status,note) VALUES(?,?,?,?,?)", hash, text, amount, "unmatched", note);
    ev.alertAdmin("topup", "💸 เงินเข้าแต่จับคู่ไม่ได้", [`ยอด: ฿${amount}`, note], 0xf59e0b);
    return { status: "unmatched", amount };
  }
  const t = cands[0];
  q.run("UPDATE topups SET ref=? WHERE id=?", "bank:" + hash.slice(0, 16), t.id);
  approveTopup(t.id, "auto:bank");
  q.run("INSERT INTO bank_events(hash,text,amount,status,topup_id) VALUES(?,?,?,?,?)", hash, text, amount, "matched", t.id);
  return { status: "matched", amount, code: t.code };
}
// Called periodically: stop showing stale auto-QR intents (nobody paid) so they don't clutter the review queue.
function expireAutoTopups() {
  return q.run("UPDATE topups SET status='rejected', note='หมดเวลา ไม่พบการโอน', decided_at=datetime('now') WHERE channel=? AND status='pending' AND created_at < datetime('now','-3 hours')", AUTO).changes;
}

module.exports = {
  strikes,
  trustAutoApprove,
  reviewLinks,  createAutoTopup, autoExpiresAt, autoMinutes, parseBankText, handleBankEvent, expireAutoTopups,
  creditWallet, tierFor, effectivePrice, onSale, stockCount, publicProduct, quote, checkout, checkLowStock,
  addStock, createTopup, approveTopup, rejectTopup, topupRisk, refundOrder, replaceItem, dailyCheckin,
  gachaState, spinGacha, redeemPoints, redeemGiftCode, addReview, genReferralCode, userPublic, evaluateCoupon, today,
};
