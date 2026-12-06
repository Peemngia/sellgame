const test = require("node:test");
const assert = require("node:assert/strict");
const { analyze, parseSlipQR, crc16 } = require("../lib/slipcheck");
const mk = (ref, bank = "014") => { const sub = "0006000001" + "0103" + bank + "0225" + ref; const body = "00" + String(sub.length).padStart(2, "0") + sub + "5102TH9104"; return body + crc16(body); };
const png = (w, h, extra = "") => { const b = Buffer.alloc(64); Buffer.from("\x89PNG\r\n\x1a\n", "latin1").copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return Buffer.concat([b, Buffer.from(extra)]); };

test("slip QR: valid CRC + structure is parsed", () => {
  const q = parseSlipQR(mk("012345678901234567890ABCD"));
  assert.ok(q.crcOk && q.structured); assert.equal(q.bankName, "SCB"); assert.equal(q.ref, "012345678901234567890ABCD");
});
test("slip QR: tampered payload fails CRC and scores high", () => {
  const good = mk("012345678901234567890ABCD"), bad = good.replace("SCB", "").replace("0123", "9123");
  assert.equal(parseSlipQR(bad).crcOk, false);
  assert.ok(analyze(png(1080, 2400), bad).flags.includes("badcrc"));
});
test("clean portrait screenshot with valid QR scores 0", () => {
  const r = analyze(png(1080, 2400), mk("012345678901234567890ABCD"));
  assert.equal(r.score, 0, r.notes.join());
});
test("editing-software signature, missing QR, odd size are flagged", () => {
  const r = analyze(png(900, 600, "tEXtSoftware\0Adobe Photoshop 25.0"), "");
  assert.ok(r.flags.includes("editor") && r.flags.includes("noqr") && r.flags.includes("ratio"));
  assert.ok(r.score >= 80);
});
