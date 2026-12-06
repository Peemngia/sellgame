// Offline forensic checks for uploaded transfer slips. No external service, no dependencies.
// This cannot prove money arrived (only the bank can) — it catches edited / generated / malformed slips and feeds a risk score.
const BANKS = { "002": "BBL", "004": "KBANK", "006": "KTB", "011": "TTB", "014": "SCB", "017": "CITI", "020": "SCBT", "022": "CIMBT", "024": "UOB", "025": "BAY", "030": "GSB", "033": "GHB", "034": "BAAC", "035": "EXIM", "066": "ISBT", "067": "TISCO", "069": "KKP", "070": "ICBC", "071": "TCRB", "073": "LHB", "098": "SME", "000": "WALLET" };

function crc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
function tlv(s) {                                    // EMV-style TLV: 2-char tag, 2-digit length, value
  const out = []; let i = 0;
  while (i + 4 <= s.length) {
    const tag = s.slice(i, i + 2), len = Number(s.slice(i + 2, i + 4));
    if (!Number.isInteger(len) || i + 4 + len > s.length) return null;
    out.push([tag, s.slice(i + 4, i + 4 + len)]); i += 4 + len;
  }
  return i === s.length ? out : null;
}
// Thai bank "slip verification" QR: 00<len>{0006 000001 | 0103 <bank> | 02<len> <txnRef>} 5102TH 9104<CRC16>
function parseSlipQR(raw) {
  raw = String(raw || "").trim();
  const r = { present: !!raw, crcOk: false, ref: "", bank: "", bankName: "", structured: false };
  if (!raw) return r;
  if (raw.length > 20 && /9104[0-9A-F]{4}$/i.test(raw)) r.crcOk = crc16(raw.slice(0, -4)) === raw.slice(-4).toUpperCase();
  const top = tlv(raw);
  const inner = top && top.find(([t]) => t === "00");
  const sub = inner && tlv(inner[1]);
  if (sub) {
    const bank = sub.find(([t]) => t === "01"), ref = sub.find(([t]) => t === "02");
    if (bank && ref && /^\d{3}$/.test(bank[1]) && /^[0-9A-Za-z]{10,35}$/.test(ref[1])) { r.structured = true; r.bank = bank[1]; r.bankName = BANKS[bank[1]] || ""; r.ref = ref[1]; }
  }
  return r;
}

const EDITORS = /(Adobe Photoshop|Photoshop|Illustrator|Lightroom|GIMP|Canva|PicsArt|Snapseed|Pixlr|Fotor|Meitu|Paint\.NET|Affinity|InShot|PhotoRoom|Facetune|Pixelmator|Krita|Figma|Inkscape|Sketch|Remini|Photopea|Fakeslip|FakeSlip|slip ?generator)/i;
const SCRIPTS = /(ImageMagick|Pillow|\bPIL\b|python|node-canvas|html2canvas|wkhtml|puppeteer|headless)/i;
const CAMERAS = /(Canon|NIKON|SONY|FUJIFILM|SAMSUNG|samsung|Apple|OPPO|vivo|HUAWEI|Xiaomi|realme)/;
function dims(buf) {
  if (buf.length > 24 && buf.toString("latin1", 1, 4) === "PNG") return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), type: "png" };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), type: "jpeg" };
      i += 2 + buf.readUInt16BE(i + 2);
    }
    return { type: "jpeg" };
  }
  return { type: "other" };
}
function analyze(buf, qrRaw) {
  let score = 0; const notes = [], flags = [];
  const add = (s, code, text) => { score += s; notes.push(text); flags.push(code); };
  const head = buf.toString("latin1", 0, Math.min(buf.length, 262144));
  const e = head.match(EDITORS); if (e) add(60, "editor", `ไฟล์มีร่องรอยโปรแกรมตกแต่ง (${e[1]})`);
  const sc = !e && head.match(SCRIPTS); if (sc) add(40, "generated", `ไฟล์น่าจะสร้างจากสคริปต์ (${sc[1]})`);
  const d = dims(buf);
  if (d.w && d.h) {
    if (d.w < 400 || d.h < 500) add(15, "small", `ภาพเล็กผิดปกติ ${d.w}×${d.h}`);
    else if (d.h / d.w < 1.15) add(15, "ratio", `สัดส่วนภาพไม่เหมือนสลิป ${d.w}×${d.h}`);
  }
  if (d.type === "jpeg" && /Exif/.test(head.slice(0, 40)) && CAMERAS.test(head.slice(0, 4096))) add(12, "photo", "เป็นรูปถ่ายจากกล้อง (ไม่ใช่สกรีนช็อตสลิป)");
  const qr = parseSlipQR(qrRaw);
  if (!qr.present) add(15, "noqr", "ไม่พบ QR ในสลิป (หรือเบราว์เซอร์อ่านไม่ได้)");
  else if (/9104[0-9A-F]{4}$/i.test(qrRaw) && !qr.crcOk) add(70, "badcrc", "QR ในสลิปมี CRC ไม่ถูกต้อง — น่าจะปลอม/ดัดแปลง");
  else if (!qr.structured) add(20, "qrformat", "รูปแบบ QR ไม่ใช่ QR สลิปธนาคาร");
  else if (!qr.bankName) add(15, "bank", `รหัสธนาคารไม่รู้จัก (${qr.bank})`);
  return { score: Math.min(100, score), notes, flags, qr, size: d.w ? `${d.w}x${d.h}` : "" };
}
module.exports = { analyze, parseSlipQR, crc16 };
