"use strict";
const test = require("node:test"), assert = require("node:assert");
const os = require("os"), path = require("path"), fs = require("fs");
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "gh-ai2-"));
process.env.DB_FILE = path.join(process.env.DATA_DIR, "t.db");
const { init, q } = require("../lib/db"); init();
const T = require("../lib/ai/tools");
const run = (n, a = {}) => T.byName[n].run(a, { admin: { id: 1, username: "a" } });

test("tool registry is large and unique", () => {
  assert.ok(T.TOOLS.length >= 90);
  assert.equal(new Set(T.TOOLS.map((t) => t.name)).size, T.TOOLS.length);
});
test("all new read tools execute against the real schema", () => {
  for (const t of T.TOOLS.slice(43).filter((x) => x.readonly && !/order_detail|user_ledger|draft_ticket/.test(x.name))) assert.doesNotThrow(() => t.run({ username: "x", code: "x", query: "a" }, {}), t.name);
});
test("category + product write tools", () => {
  const top = q.get("SELECT * FROM categories WHERE parent_id=0 ORDER BY id LIMIT 1");
  const sub = run("create_subcategory", { parent: top.name, name: "ซับทดสอบ" });
  assert.ok(sub.id);
  run("update_category", { categoryId: sub.id, icon: "star", sort: 3 });
  const p = q.get("SELECT * FROM products LIMIT 1");
  assert.equal(run("move_products_to_category", { productIds: [p.id], toCategory: "ซับทดสอบ" }).moved, 1);
  run("bulk_sale", { productIds: [p.id], percentOff: 5 }); run("end_all_sales", {});
  run("duplicate_product", { productId: p.id }); run("toggle_product", { productId: p.id, active: true });
  run("set_low_stock_threshold", { threshold: 2, all: true });
  assert.equal(run("fill_missing_descriptions", {}).filled >= 0, true);
  assert.equal(run("bulk_price_change", { productIds: [p.id], percent: 10 }).updated, 1);
  assert.ok(T.byName.bulk_price_change.danger);
  const r = run("import_products_csv", { csv: "name,price,cost,category,description,stock\nทดสอบ CSV,50,20,หมวดใหม่,desc,a:1|b:2" });
  assert.equal(r.created, 1);
});
test("content, settings, customer, ops tools", async () => {
  const f = run("create_faq", { question: "q", answer: "a" }); assert.ok(f.id); run("delete_faq", { id: f.id });
  const bn = q.get("SELECT id FROM banners LIMIT 1"); if (bn) run("update_banner", { id: bn.id, active: true });
  run("add_gacha_reward", { label: "x", type: "points", value: 5, chance: 1 }); run("set_gacha_price", { price: 10 });
  run("set_popup", { enabled: true, title: "hi" }); run("set_announcement", { text: "ประกาศ" }); run("set_theme", { primaryColor: "#112233" });
  assert.throws(() => run("set_theme", { primaryColor: "red" }));
  run("toggle_feature", { feature: "gacha", enabled: true }); assert.throws(() => run("toggle_feature", { feature: "nope", enabled: true }));
  run("update_tier", { name: "Silver", discount: 3 }); run("set_cashback", { cashbackPercent: 2 });
  run("set_auto_approve_rules", { maxAmount: 200 });
  const uid = q.run("INSERT INTO users(username,password_hash) VALUES('zed','x')").id;
  run("note_user", { username: "zed", note: "n" }); run("notify_user", { username: "zed", title: "t" }); run("grant_points", { username: "zed", points: 10 });
  run("set_user_role", { username: "zed", role: "staff" }); run("unban_user", { username: "zed" }); run("clear_fake_slip_strikes", { username: "zed" });
  assert.throws(() => run("set_user_role", { username: "zed", role: "admin" }));
  run("user_ledger", { username: "zed" });
  run("set_user_role", { username: "zed", role: "member" });
  assert.equal(q.get("SELECT points FROM users WHERE id=?", uid).points, 10);
  const { db } = require("../lib/db"); db.exec(`INSERT INTO coupons(code,type,value) VALUES('TT','percent',5)`);
  run("extend_coupon", { code: "TT", addDays: 5, addUses: 10 }); run("delete_coupon", { code: "TT" });
  const b = run("backup_now"); await new Promise((r) => setTimeout(r, 1100)); assert.ok(fs.existsSync(path.join(process.env.DATA_DIR, "backups", b.file)));
});

test("Thai local commands route to new tools", async () => {
  const { handle } = require("../lib/ai/local");
  const A = require("../lib/ai/agent"); const admin = { id: 1, username: "a" };
  const ask = (t) => handle(admin, t, { runTool: A.runTool, queueAction: A.queueAction, byName: T.byName, isDanger: T.isDanger });
  for (const t of ["สรุปเช้า", "ยอดขายแยกตามหมวด 30 วัน", "ช่วงเวลาที่ขายดี", "แบ่งกลุ่มลูกค้า", "โครงสร้างหมวดหมู่", "ตรวจความปลอดภัย", "สุขภาพระบบ", "สรุปงานค้าง", "สินค้าที่ควรเติมสต็อก", "สินค้ากำไรต่ำ"]) {
    const r = await ask(t); assert.ok(r.text && !/ทำไม่สำเร็จ/.test(r.text), t + " -> " + r.text);
  }
  assert.match((await ask("สำรองข้อมูลตอนนี้")).text, /สำรองข้อมูลแล้ว/);
  assert.match((await ask("ปิดป๊อปอัป")).text, /ปิดป๊อปอัป/);
});
