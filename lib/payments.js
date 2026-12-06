"use strict";
// External payment verification adapters. Both degrade gracefully: when not configured (or the
// remote service is unreachable) callers fall back to the manual admin-approval queue.
const { getSecrets, getSite } = require("./db");

class Unavailable extends Error {}

async function verifySlipOK(imageBuf, expectedAmount, qrText) {
  const s = getSecrets();
  const url = s.slipokUrl || process.env.SLIPOK_API_URL, key = s.slipokKey || process.env.SLIPOK_API_KEY;
  if (!url || !key) throw new Unavailable("slipok-not-configured");
  let r, j;
  try {
    r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-authorization": key },
      body: JSON.stringify({ files: imageBuf.toString("base64"), data: qrText || undefined, amount: expectedAmount, log: true }),
      signal: AbortSignal.timeout(15000),
    });
    j = await r.json();
  } catch (e) { throw new Unavailable("slipok-unreachable: " + e.message); }
  if (!j || !j.success || !j.data) return { ok: false, reason: (j && (j.message || j.code)) || "สลิปไม่ถูกต้อง" };
  const amount = Number(j.data.amount || 0);
  const ref = String(j.data.transRef || "");
  if (!ref || !(amount > 0)) return { ok: false, reason: "อ่านยอดเงิน/เลขอ้างอิงจากสลิปไม่ได้" };
  // Receiver sanity check when the API exposes a masked account number
  const bank = getSite().bank;
  const want = String(bank.promptpayId || bank.accountNumber || "").replace(/\D/g, "").slice(-4);
  const got = String(j.data.receiver?.account?.value || j.data.receiver?.proxy?.value || j.data.receivingBank || "").replace(/\D/g, "").slice(-4);
  if (want && got && want !== got) return { ok: false, reason: "บัญชีผู้รับในสลิปไม่ตรงกับบัญชีร้าน" };
  return { ok: true, amount, ref };
}

const TM_ERR = {
  VOUCHER_OUT_OF_STOCK: "ซองอั่งเปานี้ถูกรับไปแล้ว",
  VOUCHER_NOT_FOUND: "ไม่พบซองอั่งเปานี้",
  VOUCHER_EXPIRED: "ซองอั่งเปาหมดอายุแล้ว",
  TARGET_USER_NOT_FOUND: "เบอร์รับเงินของร้านไม่ถูกต้อง",
  CANNOT_GET_OWN_VOUCHER: "ไม่สามารถรับซองของตัวเองได้",
  INTERNAL_ERROR: "ระบบ TrueMoney ขัดข้อง ลองใหม่อีกครั้ง",
};
async function redeemTrueMoney(hash) {
  const s = getSecrets();
  const phone = String(getSite().truemoney.phone || "").replace(/\D/g, "");
  if (!phone) throw new Unavailable("truemoney-phone-missing");
  const custom = s.truemoneyApiUrl || process.env.TRUEMONEY_API_URL;
  let j;
  try {
    const r = await fetch(custom || `https://gift.truemoney.com/campaign/vouchers/${hash}/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
      body: JSON.stringify(custom ? { voucher: hash, phone } : { mobile: phone, voucher_hash: hash }),
      signal: AbortSignal.timeout(15000),
    });
    j = await r.json();
  } catch (e) { throw new Unavailable("truemoney-unreachable: " + e.message); }
  if (custom && j && "success" in j) {
    return j.success && Number(j.amount) > 0 ? { ok: true, amount: Number(j.amount) } : { ok: false, reason: j.message || "รับซองไม่สำเร็จ" };
  }
  const code = j?.status?.code;
  if (code === "SUCCESS") {
    const amount = Number(String(j.data?.my_ticket?.amount_baht || j.data?.voucher?.amount_baht || 0).replace(/,/g, ""));
    if (amount > 0) return { ok: true, amount };
  }
  if (code && TM_ERR[code]) return { ok: false, reason: TM_ERR[code] };
  throw new Unavailable("truemoney-unknown-response");
}

const slipConfigured = () => !!((getSecrets().slipokUrl || process.env.SLIPOK_API_URL) && (getSecrets().slipokKey || process.env.SLIPOK_API_KEY));
module.exports = { Unavailable, verifySlipOK, redeemTrueMoney, slipConfigured };
