// ใช้: node scripts/import-v1.js path/to/database.sqlite
// นำเข้าข้อมูลจากเว็บเวอร์ชันเก่า (v1): สมาชิก หมวดหมู่ สินค้า สต็อก คูปอง
// หมายเหตุ: รหัสผ่านเก่าเป็น bcrypt — ต้องติดตั้ง `npm i bcryptjs` เพื่อให้สมาชิกเก่าล็อกอินด้วยรหัสเดิมได้
const { DatabaseSync } = require("node:sqlite");
const { q, tx, init } = require("../lib/db");
const A = require("../lib/auth");
const file = process.argv[2];
if (!file) { console.error("ระบุไฟล์: node scripts/import-v1.js database.sqlite"); process.exit(1); }
init();
const old = new DatabaseSync(file, { readOnly: true });
const all = (sql) => { try { return old.prepare(sql).all(); } catch { return []; } };
const n = { users: 0, categories: 0, products: 0, stocks: 0, coupons: 0 };
const catMap = {}, prodMap = {};
tx(() => {
  for (const u of all("SELECT * FROM users")) {
    if (q.get("SELECT 1 x FROM users WHERE username=?", u.username)) continue;
    q.run("INSERT INTO users(username,email,password_hash,role,balance,banned,referral_code) VALUES(?,?,?,?,?,?,?)",
      u.username, u.email || "", u.password_hash, u.role === "admin" ? "admin" : "member", u.balance || 0, u.banned ? 1 : 0, "R" + require("node:crypto").randomBytes(4).toString("hex").toUpperCase());
    n.users++;
  }
  for (const c of all("SELECT * FROM categories")) { catMap[c.id] = q.run("INSERT INTO categories(name,description,image,featured) VALUES(?,?,?,?)", c.name, c.description || "", c.image || "", c.featured ? 1 : 0).id; n.categories++; }
  for (const p of all("SELECT * FROM products")) { prodMap[p.id] = q.run("INSERT INTO products(category_id,name,price,image,description,featured) VALUES(?,?,?,?,?,?)", catMap[p.category_id] ?? null, p.name, p.price, p.image || "", p.description || "", p.featured ? 1 : 0).id; n.products++; }
  for (const s of all("SELECT * FROM product_stocks WHERE is_sold=0")) {
    if (!prodMap[s.product_id]) continue;
    try { q.run("INSERT INTO product_stocks(product_id,secret_enc,fp) VALUES(?,?,?)", prodMap[s.product_id], A.encrypt(s.secret_data), A.fingerprint(s.secret_data)); n.stocks++; } catch {}
  }
  for (const c of all("SELECT * FROM coupons")) {
    try { q.run("INSERT INTO coupons(code,type,value,max_uses,used,active) VALUES(?,?,?,?,?,?)", c.code, c.type === "percent" ? "percent" : "fixed", c.value, c.max_uses || 100, c.used || 0, c.active ? 1 : 0); n.coupons++; } catch {}
  }
});
console.log("นำเข้าสำเร็จ:", n);
