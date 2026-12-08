"use strict";
// SQLite via Node's built-in node:sqlite (Node >= 22.5). No native modules to compile.
const { DatabaseSync } = require("node:sqlite");
const path = require("path");
const { DATA_DIR } = require("./auth");

const FILE = process.env.DB_FILE || path.join(DATA_DIR, "gamehub.db");
const db = new DatabaseSync(FILE);
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;");

const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) { s = db.prepare(sql); cache.set(sql, s); }
  return s;
}
const q = {
  get: (sql, ...p) => stmt(sql).get(...p),
  all: (sql, ...p) => stmt(sql).all(...p),
  run: (sql, ...p) => {
    const r = stmt(sql).run(...p);
    return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
  },
  exec: (sql) => db.exec(sql),
};

let depth = 0;
function tx(fn) {
  if (depth > 0) return fn(); // nested: join outer transaction
  db.exec("BEGIN IMMEDIATE");
  depth++;
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch {}
    throw e;
  } finally { depth--; }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  balance REAL NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  total_spent REAL NOT NULL DEFAULT 0,
  banned INTEGER NOT NULL DEFAULT 0,
  token_ver INTEGER NOT NULL DEFAULT 0,
  referral_code TEXT UNIQUE,
  referred_by INTEGER,
  referral_rewarded INTEGER NOT NULL DEFAULT 0,
  checkin_streak INTEGER NOT NULL DEFAULT 0,
  last_checkin TEXT,
  totp_secret TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  must_change_pw INTEGER NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  last_login_at TEXT, last_ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT DEFAULT '', image TEXT DEFAULT '',
  featured INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  price REAL NOT NULL,
  sale_price REAL, sale_ends_at TEXT,
  cost REAL NOT NULL DEFAULT 0,
  image TEXT DEFAULT '', description TEXT DEFAULT '', details TEXT DEFAULT '', tags TEXT DEFAULT '',
  featured INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0,
  low_stock INTEGER NOT NULL DEFAULT 3,
  max_qty INTEGER NOT NULL DEFAULT 10,
  warranty_hours INTEGER NOT NULL DEFAULT 24,
  views INTEGER NOT NULL DEFAULT 0, sold_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_products_cat ON products(category_id);

CREATE TABLE IF NOT EXISTS product_stocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  secret_enc TEXT NOT NULL,
  fp TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available',   -- available | sold | void
  sold_to INTEGER, order_id INTEGER, sold_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(product_id, fp)
);
CREATE INDEX IF NOT EXISTS idx_stock_avail ON product_stocks(product_id, status);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  subtotal REAL NOT NULL, tier_discount REAL NOT NULL DEFAULT 0, discount REAL NOT NULL DEFAULT 0,
  fee REAL NOT NULL DEFAULT 0, total REAL NOT NULL,
  coupon_code TEXT, status TEXT NOT NULL DEFAULT 'completed', refunded REAL NOT NULL DEFAULT 0,
  points_earned INTEGER NOT NULL DEFAULT 0, note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER, product_name TEXT NOT NULL,
  unit_price REAL NOT NULL, cost REAL NOT NULL DEFAULT 0,
  stock_id INTEGER, refunded INTEGER NOT NULL DEFAULT 0, replaced_of INTEGER
);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS topups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  channel TEXT NOT NULL,                      -- promptpay | truemoney | giftcode | admin
  amount REAL NOT NULL, ref TEXT, slip_path TEXT, slip_hash TEXT,
  status TEXT NOT NULL DEFAULT 'pending',     -- pending | approved | rejected
  verified_by TEXT, note TEXT DEFAULT '', risk_score INTEGER NOT NULL DEFAULT 0, risk_notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_topups_status ON topups(status, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_topup_ref ON topups(channel, ref) WHERE ref IS NOT NULL AND ref <> '' AND status <> 'rejected';
CREATE UNIQUE INDEX IF NOT EXISTS uq_topup_slip ON topups(slip_hash) WHERE slip_hash IS NOT NULL AND status <> 'rejected';

CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL, amount REAL NOT NULL, balance_after REAL NOT NULL,
  ref TEXT, note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id, id DESC);

CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  type TEXT NOT NULL,                         -- percent | fixed | topup_gift
  value REAL NOT NULL, min_spend REAL NOT NULL DEFAULT 0, max_discount REAL,
  max_uses INTEGER NOT NULL DEFAULT 100, used INTEGER NOT NULL DEFAULT 0, per_user INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT, product_id INTEGER, category_id INTEGER, user_id INTEGER,
  active INTEGER NOT NULL DEFAULT 1, note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS coupon_uses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  coupon_id INTEGER NOT NULL, user_id INTEGER NOT NULL, order_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cuses ON coupon_uses(coupon_id, user_id);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL, comment TEXT DEFAULT '', reply TEXT DEFAULT '', hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(product_id, user_id)
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  subject TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'general', order_code TEXT,
  status TEXT NOT NULL DEFAULT 'open',        -- open | answered | closed
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ticket_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  sender TEXT NOT NULL, user_id INTEGER, body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, title TEXT NOT NULL, body TEXT DEFAULT '', kind TEXT DEFAULT 'info', link TEXT DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read, id DESC);

CREATE TABLE IF NOT EXISTS favorites (user_id INTEGER NOT NULL, product_id INTEGER NOT NULL, PRIMARY KEY(user_id, product_id));
CREATE TABLE IF NOT EXISTS restock_subs (user_id INTEGER NOT NULL, product_id INTEGER NOT NULL, PRIMARY KEY(user_id, product_id));

CREATE TABLE IF NOT EXISTS banners (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, subtitle TEXT DEFAULT '', image TEXT DEFAULT '',
  link TEXT DEFAULT '', sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS shortcuts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT DEFAULT '', icon TEXT DEFAULT 'zap', sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS faqs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT NOT NULL, answer TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS gacha_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL, type TEXT NOT NULL, value REAL NOT NULL DEFAULT 0,
  chance REAL NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS gacha_spins (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, reward_id INTEGER, label TEXT, cost REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id INTEGER, actor_name TEXT, action TEXT NOT NULL, target TEXT DEFAULT '',
  detail TEXT DEFAULT '', via TEXT DEFAULT 'panel', ip TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS security_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, event TEXT NOT NULL, ip TEXT, ua TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ai_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, admin_id INTEGER NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, meta TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ai_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, admin_id INTEGER NOT NULL, tool TEXT NOT NULL, args TEXT NOT NULL, summary TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', result TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), decided_at TEXT
);
CREATE TABLE IF NOT EXISTS bank_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT NOT NULL, text TEXT NOT NULL, amount REAL,
  status TEXT NOT NULL,                          -- matched | unmatched | ignored | duplicate
  topup_id INTEGER, note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bank_events_hash ON bank_events(hash, created_at);
CREATE TABLE IF NOT EXISTS webhook_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, target TEXT, event TEXT, ok INTEGER, detail TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

// ---------- settings ----------
const DEFAULT_SITE = {
  storeName: "第一碼閣",
  siteUrl: "",
  tagline: "ร้านขายรหัสเกมอันดับ 1 ส่งอัตโนมัติ 24 ชั่วโมง",
  heroTitle: "第一碼閣 ร้านขายรหัสเกมอันดับ 1",
  description: "ศูนย์รวมรหัสเกมคุณภาพ ไอดีแท้ และโค้ดเกมราคาคุ้มค่า ระบบส่งสินค้าอัตโนมัติทันทีหลังชำระเงิน",
  logoUrl: "/assets/logo.svg",
  popup: { enabled: false, title: "", body: "", image: "", link: "", buttonText: "ดูเลย", version: 1 },
  primaryColor: "#2a0f0a",
  accentColor: "#c1121f",
  announcement: "เปิดให้บริการ 24 ชั่วโมง! ใช้โค้ด WELCOME10 ลดทันที 10%",
  showAnnouncement: true,
  maintenanceMode: false,
  maintenanceMessage: "ร้านปิดปรับปรุงชั่วคราว กลับมาเร็วๆ นี้",
  contacts: { discord: "", facebook: "", instagram: "", line: "", telegram: "", email: "" },
  bank: { trust: { enabled: true, minApproved: 0, maxAmount: 300, dailyCap: 500, globalDailyCap: 3000, maxRisk: 25 }, autoMatch: true, autoMinutes: 30, bankName: "ธนาคารกสิกรไทย (KBank)", accountNumber: "", accountName: "", promptpayId: "", promptpayEnabled: true, slipEnabled: true },
  truemoney: { phone: "", enabled: true },
  topup: { min: 10, max: 50000, uniqueSatang: false },
  fee: { enabled: false, percent: 3 },
  features: { gacha: true, checkin: true, reviews: true, tickets: true, referral: true, favorites: true, assistant: true, liveToast: true, flashSale: true },
  checkin: { reward: 2, streakBonus: 10, streakDays: 7 },
  gacha: { price: 20, freeDaily: true },
  loyalty: {
    cashbackPercent: 1,
    tiers: [
      { name: "Bronze", min: 0, discount: 0, color: "#b45309" },
      { name: "Silver", min: 1000, discount: 2, color: "#64748b" },
      { name: "Gold", min: 5000, discount: 4, color: "#ca8a04" },
      { name: "Diamond", min: 20000, discount: 6, color: "#0891b2" },
    ],
  },
  referral: { bonus: 20, minOrder: 50 },
  terms: "1. เมื่อได้รับรหัสเกมแล้ว กรุณาเปลี่ยนรหัสผ่านและอีเมลผูกบัญชีทันที\n2. กรุณาบันทึกวิดีโอหน้าจอขณะเข้าสู่ระบบครั้งแรกไว้เป็นหลักฐานหากต้องการเคลมสินค้า\n3. ยอดเงินที่เติมเข้าระบบไม่สามารถถอนเป็นเงินสดได้\n4. สินค้าดิจิทัลที่ส่งมอบแล้วไม่สามารถคืนเงินได้ ยกเว้นกรณีรหัสใช้งานไม่ได้ตามเงื่อนไขรับประกัน",
  ai: { provider: "local", model: "", baseUrl: "", assistantEnabled: true, assistantName: "น้องแฮบ" },
  notify: { purchase: true, topup: true, lowStock: true, ticket: true, newUser: false, dailySummary: true },
};
const DEFAULT_SECRETS = {
  aiKeys: {}, discordWebhook: "", telegramBotToken: "", telegramChatId: "",
  slipokUrl: "", slipokKey: "", truemoneyApiUrl: "", bankWebhookKey: "",
};

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
function deepMerge(base, over) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  if (!isObj(over)) return out;
  for (const k of Object.keys(over)) {
    out[k] = isObj(base?.[k]) && isObj(over[k]) ? deepMerge(base[k], over[k]) : over[k];
  }
  return out;
}
let siteCache = null, secretsCache = null;
function getSite() {
  if (siteCache) return siteCache;
  const row = q.get("SELECT value FROM settings WHERE key='site'");
  siteCache = deepMerge(DEFAULT_SITE, row ? JSON.parse(row.value) : {});
  return siteCache;
}
function saveSite(patch) {
  const merged = deepMerge(getSite(), patch);
  q.run("INSERT INTO settings(key,value) VALUES('site',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(merged));
  siteCache = merged;
  return merged;
}
function getSecrets() {
  if (secretsCache) return secretsCache;
  const { decrypt } = require("./auth");
  const row = q.get("SELECT value FROM settings WHERE key='secrets'");
  let obj = {};
  if (row) { try { obj = JSON.parse(decrypt(row.value)); } catch { obj = {}; } }
  secretsCache = deepMerge(DEFAULT_SECRETS, obj);
  return secretsCache;
}
function saveSecrets(patch) {
  const { encrypt } = require("./auth");
  const merged = deepMerge(getSecrets(), patch);
  q.run("INSERT INTO settings(key,value) VALUES('secrets',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", encrypt(JSON.stringify(merged)));
  secretsCache = merged;
  return merged;
}

// ---------- init ----------
function ensureColumn(table, col, ddl) {
  if (!q.all(`PRAGMA table_info(${table})`).some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
}
function init() {
  db.exec(SCHEMA);
  ensureColumn("categories", "parent_id", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("categories", "icon", "TEXT NOT NULL DEFAULT ''");
  seedIfEmpty();
  // one-time branding migration for stores still on the old default look
  const cur = q.get("SELECT value FROM settings WHERE key='site'");
  if (cur) { const o = JSON.parse(cur.value); if (o.storeName === "GAMEHUB" && (!o.logoUrl || o.logoUrl === "/assets/logo.jpg")) saveSite({ storeName: DEFAULT_SITE.storeName, tagline: DEFAULT_SITE.tagline, heroTitle: DEFAULT_SITE.heroTitle, logoUrl: DEFAULT_SITE.logoUrl, primaryColor: DEFAULT_SITE.primaryColor, accentColor: DEFAULT_SITE.accentColor }); }
}

function seedIfEmpty() {
  const { encrypt, fingerprint } = require("./auth");
  if (q.get("SELECT COUNT(*) c FROM categories").c > 0 || process.env.SEED_DEMO === "0") return;
  tx(() => {
    const cat = (name, description, image, featured = 1) =>
      q.run("INSERT INTO categories(name,description,image,featured,sort) VALUES(?,?,?,?,?)", name, description, image, featured, 0).id;
    const rpg = cat("ไอดีเกม RPG & Adventure", "ไอดีเริ่มต้นและไอดีฟาร์มพร้อมเล่น", "/assets/rpg.jpg");
    const fps = cat("ไอดีเกม FPS & Esports", "ไอดีแรงค์สูง สกินครบ เปลี่ยนเมลได้", "/assets/fps.jpg");
    const code = cat("โค้ดเกม & Gift Card", "Steam Wallet, Riot Pin และบัตรเติมเกม", "/assets/banner.jpg");
    const vip = cat("ไอดีแรร์ / VIP", "รหัสคัดพิเศษ ตัวละครครบ พร้อมลุย", "/assets/rpg.jpg", 0);
    const prod = (c, name, price, cost, img, desc, featured, stocks, sale) => {
      const id = q.run(
        "INSERT INTO products(category_id,name,price,cost,image,description,featured,sale_price,sale_ends_at,tags) VALUES(?,?,?,?,?,?,?,?,?,?)",
        c, name, price, cost, img, desc, featured, sale ? sale[0] : null, sale ? sale[1] : null, ""
      ).id;
      for (const s of stocks) q.run("INSERT INTO product_stocks(product_id,secret_enc,fp) VALUES(?,?,?)", id, encrypt(s), fingerprint(s));
      return id;
    };
    prod(rpg, "ไอดี Starter RPG เพชร 15,000+ (เปลี่ยนเมลได้)", 199, 120, "/assets/rpg.jpg",
      "ไอดีใหม่สะอาด เซิร์ฟเวอร์เอเชีย มีเพชร 15,000+ พร้อมตัวละคร 5 ดาวสุ่ม 1 ตัว เปลี่ยนอีเมลและรหัสผ่านได้ทันที", 1,
      ["ID: rpg_asia_9011 | Pass: SkyBlade#2026 | Mail: clean9011@mail.test", "ID: rpg_asia_9012 | Pass: SkyBlade#8821 | Mail: clean9012@mail.test", "ID: rpg_asia_9013 | Pass: SkyBlade#4410 | Mail: clean9013@mail.test"]);
    prod(fps, "ไอดี FPS Cyber Rank Diamond + สกินปืน 5 ชิ้น", 450, 300, "/assets/fps.jpg",
      "แรงค์ Diamond ปัจจุบัน มีสกินปืนระดับ Legendary 5 ชิ้น ไม่ติดแบน ประวัติขาวสะอาด", 1,
      ["User: cyber_pro_07 | Pass: NeoAim!991 | Recovery: REC-7721-AA", "User: cyber_pro_12 | Pass: NeoAim!552 | Recovery: REC-8842-BB"],
      [399, new Date(Date.now() + 3 * 86400e3).toISOString()]);
    prod(code, "Gift Code เติมเกม 300 THB (ส่งโค้ดทันที)", 285, 270, "/assets/banner.jpg",
      "รหัสบัตรเติมเกมมูลค่า 300 บาท ลดพิเศษจากหน้าร้าน ใช้เติมได้ทันทีตลอด 24 ชม.", 1,
      ["GIFT-300-XXXX-9912-ABCD", "GIFT-300-YYYY-4421-EFGH", "GIFT-300-ZZZZ-7730-IJKL", "GIFT-300-WWWW-1190-MNOP"]);
    prod(vip, "ไอดี VIP Endgame ตัวครบ + อาวุธประจำตัว", 890, 600, "/assets/rpg.jpg",
      "ไอดีระดับสูง AR/Level เต็ม พร้อมทีมเมต้าและอาวุธประจำตัว 3 ชิ้น", 1,
      ["ID: vip_legend_01 | Pass: UltraKey#774 | MailPass: Mail#774"]);

    q.run("INSERT INTO coupons(code,type,value,max_uses,note) VALUES('WELCOME10','percent',10,100,'ส่วนลดต้อนรับ')");
    q.run("INSERT INTO coupons(code,type,value,min_spend,max_uses,note) VALUES('SAVE20','fixed',20,100,50,'ลด 20 บาท เมื่อซื้อครบ 100')");
    q.run("INSERT INTO coupons(code,type,value,max_uses,note) VALUES('GIFT50','topup_gift',50,20,'กิ๊ฟโค้ดเครดิต 50 บาท')");

    q.run("INSERT INTO banners(title,subtitle,image,link,sort) VALUES('โปรโมชั่นเปิดร้านใหม่ ลดสูงสุด 20%','ส่งรหัสอัตโนมัติ 24 ชั่วโมง ปลอดภัย','/assets/banner.jpg','/shop',1)");
    q.run("INSERT INTO banners(title,subtitle,image,link,sort) VALUES('เติมเงินง่ายๆ ผ่าน PromptPay & TrueMoney','ไม่มีขั้นต่ำ ยอดเข้าทันทีหลังตรวจสอบ','/assets/fps.jpg','/topup',2)");
    q.run("INSERT INTO shortcuts(title,description,icon,sort) VALUES('ส่งสินค้าอัตโนมัติ','รับรหัสเกมทันทีหลังกดซื้อ','zap',1)");
    q.run("INSERT INTO shortcuts(title,description,icon,sort) VALUES('เติมเงินไว 24 ชม.','รองรับ PromptPay / TrueMoney / กิ๊ฟโค้ด','wallet',2)");
    q.run("INSERT INTO shortcuts(title,description,icon,sort) VALUES('รับประกันสินค้า','เคลมได้ผ่านระบบแจ้งปัญหา ตรวจสอบทุกไอดี','shield',3)");
    const faq = [
      ["ซื้อแล้วได้รับรหัสเมื่อไหร่?", "ทันทีหลังกดยืนยันการสั่งซื้อ ระบบจะแสดงรหัสบนหน้าจอและเก็บไว้ในหน้า 'ประวัติการสั่งซื้อ' ตลอดไป"],
      ["เติมเงินใช้เวลานานไหม?", "TrueMoney อั่งเปาและกิ๊ฟโค้ดเข้าทันที ส่วน PromptPay ที่แนบสลิป หากระบบตรวจสอบอัตโนมัติได้จะเข้าทันที มิฉะนั้นแอดมินจะตรวจสอบภายในไม่กี่นาที"],
      ["รหัสใช้งานไม่ได้ต้องทำอย่างไร?", "เข้าไปที่ 'ประวัติการสั่งซื้อ' กดปุ่ม 'แจ้งปัญหา/เคลม' ภายในระยะเวลารับประกัน แนบรายละเอียดหรือคลิปวิดีโอ แอดมินจะตรวจสอบและเปลี่ยนรหัสให้"],
      ["ถอนเครดิตเป็นเงินสดได้หรือไม่?", "ไม่สามารถถอนเป็นเงินสดได้ เครดิตใช้ซื้อสินค้าในร้านเท่านั้น"],
    ];
    faq.forEach((f, i) => q.run("INSERT INTO faqs(question,answer,sort) VALUES(?,?,?)", f[0], f[1], i));
    [["เครดิต +฿5", "credit", 5, 40], ["เครดิต +฿20", "credit", 20, 25], ["แต้มสะสม +50", "points", 50, 18], ["เครดิต +฿50", "credit", 50, 10], ["คูปองลด 15%", "coupon", 15, 6], ["แจ็คพอต +฿200", "credit", 200, 1]]
      .forEach((r) => q.run("INSERT INTO gacha_rewards(label,type,value,chance) VALUES(?,?,?,?)", ...r));
  });
}

function audit(actor, action, target = "", detail = "", via = "panel", ip = "") {
  try {
    q.run("INSERT INTO audit_logs(actor_id,actor_name,action,target,detail,via,ip) VALUES(?,?,?,?,?,?,?)",
      actor?.id || null, actor?.username || "system", action, String(target).slice(0, 200), String(detail).slice(0, 2000), via, ip);
  } catch {}
}

module.exports = { db, q, tx, init, getSite, saveSite, getSecrets, saveSecrets, DEFAULT_SITE, audit, deepMerge, FILE };
