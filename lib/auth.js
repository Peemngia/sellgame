"use strict";
// Zero-dependency auth helpers: scrypt password hashing, HS256 JWT, RFC6238 TOTP, AES-256-GCM.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

// Persistent secrets: env first, otherwise generated once and kept in data/.secrets.json
function loadSecrets() {
  const file = path.join(DATA_DIR, ".secrets.json");
  let s = {};
  try { s = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  let dirty = false;
  if (!s.jwt) { s.jwt = crypto.randomBytes(48).toString("hex"); dirty = true; }
  if (!s.enc) { s.enc = crypto.randomBytes(32).toString("hex"); dirty = true; }
  if (dirty) fs.writeFileSync(file, JSON.stringify(s), { mode: 0o600 });
  const jwtKey = process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16 && !/change_this/.test(process.env.JWT_SECRET)
    ? process.env.JWT_SECRET : s.jwt;
  const encKey = crypto.createHash("sha256").update(process.env.ENCRYPTION_KEY || s.enc).digest();
  return { jwtKey, encKey };
}
const { jwtKey, encKey } = loadSecrets();

// ---------- password ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const dk = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("hex")}$${dk.toString("hex")}`;
}
function verifyPassword(pw, stored) {
  if (!stored) return false;
  if (stored.startsWith("scrypt$")) {
    const [, saltHex, hashHex] = stored.split("$");
    const dk = crypto.scryptSync(String(pw), Buffer.from(saltHex, "hex"), 64, { N: 16384, r: 8, p: 1 });
    const want = Buffer.from(hashHex, "hex");
    return want.length === dk.length && crypto.timingSafeEqual(dk, want);
  }
  // legacy bcrypt hashes from the v1 database (only if bcryptjs happens to be installed)
  if (/^\$2[aby]\$/.test(stored)) {
    try { return require("bcryptjs").compareSync(String(pw), stored); } catch { return false; }
  }
  return false;
}
const needsRehash = (stored) => !String(stored || "").startsWith("scrypt$");

// ---------- JWT (HS256) ----------
const b64u = (b) => Buffer.from(b).toString("base64url");
function signJWT(payload, ttlSec = 7 * 86400) {
  const head = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64u(JSON.stringify({ ...payload, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + ttlSec }));
  const sig = crypto.createHmac("sha256", jwtKey).update(head + "." + body).digest("base64url");
  return `${head}.${body}.${sig}`;
}
function verifyJWT(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const sig = crypto.createHmac("sha256", jwtKey).update(parts[0] + "." + parts[1]).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(parts[2]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    if (!p.exp || p.exp < Date.now() / 1000) return null;
    return p;
  } catch { return null; }
}

// ---------- TOTP ----------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Encode(buf) {
  let bits = 0, val = 0, out = "";
  for (const byte of buf) {
    val = (val << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function base32Decode(s) {
  let bits = 0, val = 0; const out = [];
  for (const ch of String(s).toUpperCase().replace(/=+$/, "")) {
    const i = B32.indexOf(ch); if (i < 0) continue;
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
const newTotpSecret = () => base32Encode(crypto.randomBytes(20));
function totpAt(secret, counter) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", base32Decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const code = ((h[o] & 0x7f) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1e6;
  return String(code).padStart(6, "0");
}
function verifyTotp(secret, code) {
  code = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return false;
  const c = Math.floor(Date.now() / 30000);
  for (const d of [-1, 0, 1]) if (totpAt(secret, c + d) === code) return true;
  return false;
}
const totpUri = (secret, user, issuer) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(user)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;

// ---------- AES-256-GCM for stock secrets / API keys at rest ----------
function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", encKey, iv);
  const enc = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
  return "enc1:" + Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
}
function decrypt(blob) {
  if (typeof blob !== "string" || !blob.startsWith("enc1:")) return blob; // legacy plaintext
  const raw = Buffer.from(blob.slice(5), "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", encKey, raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}
// deterministic fingerprint for duplicate detection without decrypting
const fingerprint = (s) => crypto.createHmac("sha256", encKey).update(String(s).trim()).digest("hex");

module.exports = {
  DATA_DIR, hashPassword, verifyPassword, needsRehash, signJWT, verifyJWT,
  newTotpSecret, verifyTotp, totpUri, totpAt, encrypt, decrypt, fingerprint,
};
