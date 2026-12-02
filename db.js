const sqlite3 = require("sqlite3").verbose();
const bcrypt = require("bcryptjs");
const path = require("path");

const db = new sqlite3.Database(path.join(__dirname, "database.sqlite"));

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
  });
}

async function initDB() {
  await run(`CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`);

  await run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT,
    password_hash TEXT NOT NULL,
    role TEXT DEFAULT 'member',
    balance REAL DEFAULT 0,
    banned INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    image TEXT,
    featured INTEGER DEFAULT 1
  )`);

  await run(`CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER,
    name TEXT NOT NULL,
    price REAL NOT NULL,
    image TEXT,
    description TEXT,
    featured INTEGER DEFAULT 1,
    FOREIGN KEY(category_id) REFERENCES categories(id)
  )`);

  await run(`CREATE TABLE IF NOT EXISTS product_stocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    secret_data TEXT NOT NULL,
    is_sold INTEGER DEFAULT 0,
    sold_to_user_id INTEGER,
    sold_at TEXT,
    FOREIGN KEY(product_id) REFERENCES products(id)
  )`);

  await run(`CREATE TABLE IF NOT EXISTS coupons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    type TEXT NOT NULL,
    value REAL NOT NULL,
    max_uses INTEGER DEFAULT 100,
    used INTEGER DEFAULT 0,
    active INTEGER DEFAULT 1
  )`);

  await run(`CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_code TEXT UNIQUE NOT NULL,
    user_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    qty INTEGER NOT NULL,
    total REAL NOT NULL,
    delivered_items TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS topups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topup_code TEXT UNIQUE NOT NULL,
    user_id INTEGER NOT NULL,
    channel TEXT NOT NULL,
    amount REAL NOT NULL,
    ref TEXT,
    status TEXT DEFAULT 'สำเร็จ',
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  )`);

  // First registered user automatically becomes Admin

  // Seed default settings
  const existingSettings = await get(`SELECT value FROM settings WHERE key = 'site'`);
  if (!existingSettings) {
    const defaultSite = {
      storeName: "GAMEHUB",
      heroTitle: "ยินดีต้อนรับสู่ GAMEHUB ร้านขายรหัสเกมอัตโนมัติ",
      logoUrl: "",
      primaryColor: "#111827",
      secondaryColor: "#374151",
      feeEnabled: false,
      feePercent: 3,
      announcement: "เปิดให้บริการซื้อรหัสเกมและโค้ดเกมอัตโนมัติ 24 ชั่วโมง! ใช้โค้ด WELCOME10 ลดทันที 10%",
      description: "ศูนย์รวมรหัสเกมคุณภาพ ไอดีแท้ สุ่มไอดี และโค้ดเกมราคาคุ้มค่า ระบบส่งสินค้าอัตโนมัติทันทีหลังชำระเงิน ปลอดภัย 100%",
      fontFamily: "Prompt",
      contacts: {
        discord: "https://discord.gg/gamehub-th",
        facebook: "https://facebook.com/gamehubth",
        instagram: "",
        line: "https://line.me/R/ti/p/@gamehub",
        telegram: ""
      },
      webhook: { url: "", notifyPurchase: true, notifyTopup: true },
      truemoney: { phone: "0891234567", enabled: true },
      bank: {
        bankName: "ธนาคารกสิกรไทย (KBank)",
        accountNumber: "123-4-56789-0",
        accountName: "บจก. เกมฮับ ดิจิทัล",
        promptpayId: "0891234567",
        slipEnabled: true,
        promptpayEnabled: true
      }
    };
    await run(`INSERT INTO settings (key, value) VALUES ('site', ?)`, [JSON.stringify(defaultSite)]);
  }

  // Seed sample category + product + stock if empty
  const catCount = await get(`SELECT COUNT(*) AS cnt FROM categories`);
  if (catCount.cnt === 0) {
    const c1 = await run(`INSERT INTO categories (name, description, featured) VALUES ('ไอดีเกม RPG & Adventure', 'ไอดีเริ่มต้นและไอดีฟาร์มพร้อมเล่น', 1)`);
    const c2 = await run(`INSERT INTO categories (name, description, featured) VALUES ('โค้ดเกม & Gift Card', 'บัตรเติมเกมส่งโค้ดทันที 24 ชม.', 1)`);
    const p1 = await run(`INSERT INTO products (category_id, name, price, description, featured) VALUES (?, 'ไอดี Starter RPG เพชร 15,000+', 199, 'เปลี่ยนอีเมลและรหัสผ่านได้ทันที', 1)`, [c1.lastID]);
    const p2 = await run(`INSERT INTO products (category_id, name, price, description, featured) VALUES (?, 'Gift Code เติมเกม 300 THB', 285, 'ส่งรหัสโค้ดทันทีหลังชำระเงิน', 1)`, [c2.lastID]);
    await run(`INSERT INTO product_stocks (product_id, secret_data) VALUES (?, 'ID: starter_01 | Pass: Game#2026')`, [p1.lastID]);
    await run(`INSERT INTO product_stocks (product_id, secret_data) VALUES (?, 'GIFT-300-XXXX-9912-ABCD')`, [p2.lastID]);
    await run(`INSERT OR IGNORE INTO coupons (code, type, value, max_uses) VALUES ('WELCOME10', 'discount_percent', 10, 100)`);
    await run(`INSERT OR IGNORE INTO coupons (code, type, value, max_uses) VALUES ('GIFT100', 'redeem_topup', 100, 20)`);
  }
}

module.exports = { db, run, get, all, initDB };
