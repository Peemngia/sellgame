"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DATA_DIR } = require("./auth");
const { bad } = require("./util");

const UP = path.join(DATA_DIR, "uploads");
const SLIPS = path.join(DATA_DIR, "slips"); // private: served only through admin-authenticated route
fs.mkdirSync(UP, { recursive: true });
fs.mkdirSync(SLIPS, { recursive: true });

const SIGS = [
  ["png", [0x89, 0x50, 0x4e, 0x47]],
  ["jpg", [0xff, 0xd8, 0xff]],
  ["gif", [0x47, 0x49, 0x46, 0x38]],
  ["webp", null], // RIFF....WEBP
];
function detect(buf) {
  for (const [ext, sig] of SIGS) if (sig && sig.every((b, i) => buf[i] === b)) return ext;
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

// Accepts a data URL or raw base64 string. Returns { url, hash, file }.
function saveImage(dataUrl, { maxBytes = 5 * 1024 * 1024, prefix = "img", priv = false } = {}) {
  const m = /^data:image\/[a-z+.-]+;base64,(.+)$/i.exec(String(dataUrl || ""));
  const b64 = m ? m[1] : String(dataUrl || "");
  if (!b64 || b64.length < 20) throw bad("ไม่พบไฟล์รูปภาพ");
  const buf = Buffer.from(b64, "base64");
  if (buf.length > maxBytes) throw bad(`ไฟล์รูปใหญ่เกิน ${Math.round(maxBytes / 1048576)}MB`);
  const ext = detect(buf);
  if (!ext) throw bad("รองรับเฉพาะไฟล์ PNG, JPG, GIF, WEBP");
  const hash = crypto.createHash("sha256").update(buf).digest("hex");
  const file = `${prefix}-${hash.slice(0, 20)}.${ext}`;
  const full = path.join(priv ? SLIPS : UP, file);
  if (!fs.existsSync(full)) fs.writeFileSync(full, buf);
  return { url: priv ? file : "/uploads/" + file, hash, file, buf, ext };
}

module.exports = { UP, SLIPS, saveImage };
