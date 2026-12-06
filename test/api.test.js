"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gh-test-"));
process.env.DATA_DIR = dir;
process.env.ADMIN_PASSWORD = "AdminPass123";
process.env.PORT = "0";
process.env.TRUST_PROXY = "0";

const { server, ensureAdmin } = require("../server");
ensureAdmin();
let base;
test.before(async () => { await new Promise((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.closeAllConnections?.(); server.close(); });

async function call(method, url, body, token) {
  const r = await fetch(base + url, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get("content-type") || "";
  const data = ct.includes("json") ? await r.json() : await r.text();
  return { status: r.status, data };
}
const reg = async (u, extra = {}) => (await call("POST", "/api/auth/register", { username: u, password: "password123", ...extra })).data;

let adminTok, aliceTok, bobTok, aliceId, bobId;

test("health + bootstrap", async () => {
  assert.equal((await call("GET", "/api/health")).data.ok, true);
  const b = (await call("GET", "/api/bootstrap")).data;
  assert.ok(b.categories.length >= 3);
  assert.equal(b.site.ai.assistantEnabled, true);
  assert.equal(b.site.ai.apiKeys, undefined);
});

test("auth: register/login/admin, weak password, duplicate", async () => {
  const a = await call("POST", "/api/auth/login", { username: "admin", password: "AdminPass123" });
  assert.equal(a.status, 200); adminTok = a.data.token; assert.equal(a.data.user.role, "admin");
  const al = await reg("alice"); aliceTok = al.token; aliceId = al.user.id;
  const bo = await reg("bob"); bobTok = bo.token; bobId = bo.user.id;
  assert.equal(al.user.role, "member");
  assert.equal((await call("POST", "/api/auth/register", { username: "alice", password: "password123" })).status, 400);
  assert.equal((await call("POST", "/api/auth/register", { username: "x1", password: "short" })).status, 400);
  assert.equal((await call("POST", "/api/auth/login", { username: "alice", password: "nope" })).status, 401);
});

test("authz: members cannot reach admin or forge balance", async () => {
  assert.equal((await call("GET", "/api/admin/dashboard", null, aliceTok)).status, 403);
  assert.equal((await call("GET", "/api/admin/dashboard")).status, 401);
  assert.equal((await call("POST", "/api/customer-action", { action: "balance_sync", payload: { balance: 99999 } }, aliceTok)).status, 404);
  assert.equal((await call("GET", "/api/me", null, aliceTok)).data.user.balance, 0);
});

test("buying without funds fails, secrets never leak in catalog", async () => {
  const prods = (await call("GET", "/api/products")).data.products;
  assert.ok(prods.length >= 4);
  assert.ok(!JSON.stringify(prods).includes("SkyBlade"));
  const r = await call("POST", "/api/checkout", { items: [{ productId: prods[0].id, qty: 1 }] }, aliceTok);
  assert.equal(r.status, 400);
});

test("admin credit + purchase + order shows secret + ledger", async () => {
  assert.equal((await call("POST", `/api/admin/users/${aliceId}/balance`, { amount: 1000, note: "test" }, adminTok)).status, 200);
  const prods = (await call("GET", "/api/products?sort=new")).data.products;
  const p = prods.find((x) => x.name.includes("Starter RPG"));
  const before = p.stock;
  const r = await call("POST", "/api/checkout", { items: [{ productId: p.id, qty: 2 }] }, aliceTok);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.items.length, 2);
  assert.match(r.data.items[0].secret, /SkyBlade/);
  assert.equal(r.data.total, 398);
  const after = (await call("GET", `/api/products/${p.id}`)).data.product.stock;
  assert.equal(after, before - 2);
  const orders = (await call("GET", "/api/me/orders", null, aliceTok)).data.orders;
  assert.equal(orders.length, 1);
  assert.match(orders[0].items[0].secret, /SkyBlade/);
  const w = (await call("GET", "/api/me/wallet", null, aliceTok)).data;
  assert.equal(w.balance, 1000 - 398);
  assert.deepEqual(w.ledger.map((l) => l.type), ["purchase", "admin_add"]);
});

test("concurrency: last item cannot be sold twice", async () => {
  const vip = (await call("GET", "/api/products")).data.products.find((x) => x.name.includes("VIP"));
  assert.equal(vip.stock, 1);
  await call("POST", `/api/admin/users/${aliceId}/balance`, { amount: 2000 }, adminTok);
  await call("POST", `/api/admin/users/${bobId}/balance`, { amount: 2000 }, adminTok);
  const rs = await Promise.all([aliceTok, bobTok, aliceTok, bobTok].map((t) => call("POST", "/api/checkout", { items: [{ productId: vip.id, qty: 1 }] }, t)));
  assert.equal(rs.filter((r) => r.status === 200).length, 1);
  assert.equal((await call("GET", `/api/products/${vip.id}`)).data.product.stock, 0);
});

test("coupons: percent, per-user limit, min spend", async () => {
  const gift = (await call("GET", "/api/products")).data.products.find((x) => x.name.includes("Gift Code"));
  const quote = await call("POST", "/api/cart/quote", { items: [{ productId: gift.id, qty: 1 }], couponCode: "WELCOME10" }, bobTok);
  assert.equal(quote.status, 200); assert.equal(quote.data.discount, 28.5);
  const ok = await call("POST", "/api/checkout", { items: [{ productId: gift.id, qty: 1 }], couponCode: "WELCOME10" }, bobTok);
  assert.equal(ok.status, 200); assert.equal(ok.data.total, 256.5);
  const again = await call("POST", "/api/cart/quote", { items: [{ productId: gift.id, qty: 1 }], couponCode: "WELCOME10" }, bobTok);
  assert.equal(again.status, 400);
  assert.equal((await call("POST", "/api/cart/quote", { items: [{ productId: gift.id, qty: 1 }], couponCode: "NOPE" }, aliceTok)).status, 400);
});

test("gift code redeem works once per user", async () => {
  const r = await call("POST", "/api/topup/redeem", { code: "gift50" }, bobTok);
  assert.equal(r.status, 200); assert.equal(r.data.amount, 50);
  assert.equal((await call("POST", "/api/topup/redeem", { code: "GIFT50" }, bobTok)).status, 400);
});

test("topup slip -> pending -> admin approve credits once; duplicate slip rejected", async () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]).toString("base64");
  const body = { amount: 100, image: "data:image/png;base64," + png, ref: "REF123" };
  const r = await call("POST", "/api/topup/slip", body, aliceTok);
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.status, "pending");
  assert.equal((await call("POST", "/api/topup/slip", body, bobTok)).status, 400); // same image
  const list = (await call("GET", "/api/admin/topups?status=pending", null, adminTok)).data.topups;
  assert.equal(list.length, 1);
  const bal0 = (await call("GET", "/api/me", null, aliceTok)).data.user.balance;
  assert.equal((await call("POST", `/api/admin/topups/${list[0].id}/approve`, {}, adminTok)).status, 200);
  assert.equal((await call("POST", `/api/admin/topups/${list[0].id}/approve`, {}, adminTok)).status, 400);
  assert.equal((await call("GET", "/api/me", null, aliceTok)).data.user.balance, bal0 + 100);
  const fake = await call("POST", "/api/topup/slip", { amount: 100, image: "data:image/png;base64," + Buffer.from("not an image at all, just text").toString("base64") }, aliceTok);
  assert.equal(fake.status, 400);
});

test("refund returns credit and voids the code; replace gives new code", async () => {
  const orders = (await call("GET", "/api/admin/orders", null, adminTok)).data.orders;
  const o = orders.find((x) => x.username === "alice" && x.names.includes("Starter"));
  const detail = (await call("GET", `/api/admin/orders/${o.id}`, null, adminTok)).data;
  const rep = await call("POST", `/api/admin/order-items/${detail.items[0].id}/replace`, {}, adminTok);
  assert.equal(rep.status, 200); assert.notEqual(rep.data.secret, detail.items[0].secret);
  const bal0 = (await call("GET", "/api/me", null, aliceTok)).data.user.balance;
  const rf = await call("POST", `/api/admin/orders/${o.id}/refund`, { reason: "t" }, adminTok);
  assert.equal(rf.status, 200); assert.equal(rf.data.amount, 398);
  assert.equal((await call("GET", "/api/me", null, aliceTok)).data.user.balance, bal0 + 398);
  assert.equal((await call("POST", `/api/admin/orders/${o.id}/refund`, {}, adminTok)).status, 400);
});

test("checkin once/day, gacha, reviews only for buyers, tickets", async () => {
  const c = await call("POST", "/api/me/checkin", {}, aliceTok); assert.equal(c.status, 200);
  assert.equal((await call("POST", "/api/me/checkin", {}, aliceTok)).status, 400);
  const g = await call("POST", "/api/gacha/spin", {}, aliceTok); assert.equal(g.status, 200); assert.ok(g.data.reward.label);
  const gift = (await call("GET", "/api/products")).data.products.find((x) => x.name.includes("Gift Code"));
  assert.equal((await call("POST", `/api/products/${gift.id}/review`, { rating: 5, comment: "x" }, aliceTok)).status, 400);
  assert.equal((await call("POST", `/api/products/${gift.id}/review`, { rating: 5, comment: "ดีมาก" }, bobTok)).status, 200);
  assert.equal((await call("GET", `/api/products/${gift.id}`)).data.reviews.length, 1);
  const t = await call("POST", "/api/tickets", { subject: "ทดสอบ", message: "สวัสดี" }, bobTok); assert.equal(t.status, 200);
  assert.equal((await call("POST", `/api/admin/tickets/${t.data.code}/reply`, { message: "ตอบแล้ว" }, adminTok)).status, 200);
  assert.equal((await call("GET", `/api/tickets/${t.data.code}`, null, bobTok)).data.messages.length, 2);
  assert.equal((await call("GET", `/api/tickets/${t.data.code}`, null, aliceTok)).status, 404);
});

test("referral pays referrer on friend's first order", async () => {
  const code = (await call("GET", "/api/me/referral", null, aliceTok)).data.code;
  const carol = await reg("carol", { ref: code });
  await call("POST", `/api/admin/users/${carol.user.id}/balance`, { amount: 500 }, adminTok);
  const before = (await call("GET", "/api/me", null, aliceTok)).data.user.balance;
  const p = (await call("GET", "/api/products")).data.products.find((x) => x.name.includes("Gift Code"));
  assert.equal((await call("POST", "/api/checkout", { items: [{ productId: p.id, qty: 1 }] }, carol.token)).status, 200);
  assert.equal((await call("GET", "/api/me", null, aliceTok)).data.user.balance, before + 20);
});

test("admin: dashboard, product CRUD, stock dedupe, settings secrets masked, ban", async () => {
  const d = (await call("GET", "/api/admin/dashboard?days=7", null, adminTok)).data;
  assert.ok(d.kpi.orders >= 3); assert.equal(d.daily.length, 7);
  const np = await call("POST", "/api/admin/products", { name: "ทดสอบ", price: 10, categoryId: 1, stockText: "A\nB\nA\n\nC" }, adminTok);
  assert.equal(np.status, 200); assert.equal(np.data.stock.added, 3); assert.equal(np.data.stock.duplicates, 1);
  const st = await call("POST", `/api/admin/products/${np.data.id}/stock`, { text: "C\nD" }, adminTok);
  assert.equal(st.data.added, 1); assert.equal(st.data.total, 4);
  assert.equal((await call("PUT", `/api/admin/products/${np.data.id}`, { salePrice: 20 }, adminTok)).status, 400);
  await call("PUT", "/api/admin/settings", { secrets: { discordWebhook: "https://discord.com/api/webhooks/1/abc" } }, adminTok);
  const s = (await call("GET", "/api/admin/settings", null, adminTok)).data;
  assert.match(s.secrets.discordWebhook, /^••••/);
  assert.equal((await call("PUT", "/api/admin/users/" + bobId, { banned: true }, adminTok)).status, 200);
  assert.equal((await call("GET", "/api/me", null, bobTok)).status, 401);
  assert.equal((await call("POST", "/api/auth/login", { username: "bob", password: "password123" })).status, 403);
});

test("2FA enroll + login requires code", async () => {
  const { totpAt } = require("../lib/auth");
  const s = (await call("POST", "/api/me/2fa/setup", {}, aliceTok)).data;
  const code = totpAt(s.secret, Math.floor(Date.now() / 30000));
  assert.equal((await call("POST", "/api/me/2fa/enable", { code }, aliceTok)).status, 200);
  assert.equal((await call("POST", "/api/auth/login", { username: "alice", password: "password123" })).data.needs2fa, true);
  const ok = await call("POST", "/api/auth/login", { username: "alice", password: "password123", totp: code });
  assert.equal(ok.status, 200);
});

test("static: index served, path traversal blocked, CSP present", async () => {
  const r = await fetch(base + "/");
  assert.equal(r.status, 200);
  assert.ok(r.headers.get("content-security-policy"));
  const t = await fetch(base + "/..%2f..%2fserver.js");
  assert.notEqual(t.status, 200);
  assert.equal((await fetch(base + "/js/../../lib/auth.js")).status === 200, false);
});

test("auto-match top-up: unique satang QR + bank SMS webhook", async () => {
  // not enabled until a webhook key exists
  await call("PUT", "/api/admin/settings", { site: { bank: { promptpayId: "0812345678", accountName: "Test" } } }, adminTok);
  assert.equal((await call("POST", "/api/topup/auto", { amount: 100 }, aliceTok)).status, 400);
  const k = (await call("POST", "/api/admin/bank-hook/regenerate", {}, adminTok)).data.key;
  assert.ok(k.length >= 20);
  assert.equal((await call("GET", "/api/topup/info", null, aliceTok)).data.auto, true);

  const a = (await call("POST", "/api/topup/auto", { amount: 100 }, aliceTok)).data;
  const carolTok = (await reg("carol_auto")).token;
  const b = (await call("POST", "/api/topup/auto", { amount: 100 }, carolTok)).data;
  assert.ok(a.amount > 100 && a.amount < 101 && b.amount > 100 && b.amount < 101);
  assert.notEqual(a.amount, b.amount);                                  // never the same satang while both are open
  assert.equal((await call("POST", "/api/topup/auto", { amount: 100 }, aliceTok)).data.code, a.code); // reuse open QR

  const hook = (text, key = k, as = "json") => as === "json"
    ? call("POST", "/api/webhook/bank?key=" + key, { text })
    : fetch(base + "/api/webhook/bank", { method: "POST", headers: { "x-webhook-key": key, "Content-Type": "text/plain" }, body: text }).then(async (r) => ({ status: r.status, data: await r.json() }));
  const before = (await call("GET", "/api/me", null, aliceTok)).data.user.balance;

  assert.equal((await hook("เงินเข้า 100.00 บาท", "wrong")).status, 401);                // bad key
  assert.equal((await hook(`โอนเงินออก ${a.amount.toFixed(2)} บาท คงเหลือ 5,000.00`)).data.status, "ignored"); // outgoing ignored
  assert.equal((await hook("K PLUS เงินเข้า 999.99 บาท คงเหลือ 5,000.00")).data.status, "unmatched");        // nobody asked for it
  assert.equal((await call("GET", "/api/topup/auto/" + a.code, null, aliceTok)).data.status, "pending");

  const text = `บัญชี xxx-x-x1234-x เงินเข้า ${a.amount.toFixed(2)} บาท คงเหลือ 12,345.67 บาท 06/12 16:40`;
  assert.equal((await hook(text, k, "plain")).data.status, "matched");                      // plain-text body also works
  assert.equal((await hook(text)).data.status, "duplicate");                                  // SMS retry must not credit twice
  const after = (await call("GET", "/api/me", null, aliceTok)).data.user.balance;
  assert.equal(Math.round((after - before) * 100), Math.round(a.amount * 100));
  assert.equal((await call("GET", "/api/topup/auto/" + a.code, null, aliceTok)).data.status, "approved");
  assert.equal((await call("GET", "/api/topup/auto/" + b.code, null, aliceTok)).status, 404);    // other users' intents are private
  const ev = (await call("GET", "/api/admin/bank-events", null, adminTok)).data.events;
  assert.ok(ev.some((e) => e.status === "matched" && e.topup_code === a.code));
});

const { crc16 } = require("../lib/slipcheck");
const mkQr = (ref, bank = "014") => { const inner = "000600000101030" + bank.slice(0) .replace(/^/, "") ; const body = "00" + String(("0006000001" + "0103" + bank + "0225" + ref).length).padStart(2, "0") + "0006000001" + "0103" + bank + "0225" + ref + "5102TH9104"; return body + crc16(body); };

test("trust auto-approve: only returning verified customers, small amounts, daily cap", async () => {
  const dave = (await reg("dave_trust")).token;
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const slip = (n, qr) => call("POST", "/api/topup/slip", { amount: n, image: png + "", qr }, dave);
  await call("PUT", "/api/admin/settings", { site: { bank: { slipEnabled: true, trust: { enabled: true, minApproved: 1, maxAmount: 200, dailyCap: 250, maxRisk: 100 } } } }, adminTok);
  const first = (await slip(100, mkQr("A".repeat(25)))).data;                                  // new customer → must wait for a human
  assert.equal(first.status, "pending");
  const id = (await call("GET", "/api/admin/topups?status=pending", null, adminTok)).data.topups.find((t) => t.code === first.code).id;
  await call("POST", `/api/admin/topups/${id}/approve`, {}, adminTok);           // admin-verified once → now trusted
  const img2 = png.replace("AAAADUlEQVR42mP8", "AAAADUlEQVR42mP9");              // different bytes so the hash differs
  const second = (await call("POST", "/api/topup/slip", { amount: 200, image: img2, qr: mkQr("B".repeat(25)) }, dave)).data;
  assert.equal(second.status, "approved");
  assert.equal((await call("POST", "/api/topup/slip", { amount: 100, image: png.replace("AAAADUlEQVR42mP8", "AAAADUlEQVR42mP7"), qr: mkQr("B".repeat(25)) }, dave)).status, 400); // same slip QR reused
  const over = (await call("POST", "/api/topup/slip", { amount: 100, image: png.replace("AAAADUlEQVR42mP8", "AAAADUlEQVR42mP6"), qr: mkQr("C".repeat(25)) }, dave)).data;
  assert.equal(over.status, "pending");                                          // 200 + 100 > daily cap 250
});
