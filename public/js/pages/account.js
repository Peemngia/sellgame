import { api, state, store, html, raw, icon, baht, num, dt, ago, mount, $, on, onMany, toast, fail, modal, confirmBox, statusBadge, readImage, download, copy } from "../lib.js";
import { route, navigate, render } from "../router.js";
import { qrSvg, promptPayPayload } from "../qr.js";
import { refreshMe, openAuth } from "../auth.js";

const need = (fn) => async (ctx) => {
  if (!state.user) { mount($("#view"), html`<div class="container section"><div class="empty card">${icon("lock", 40)}<p>กรุณาเข้าสู่ระบบเพื่อใช้งานส่วนนี้</p><button class="btn primary mt" data-act="login">เข้าสู่ระบบ</button></div></div>`); return; }
  return fn(ctx);
};
const loading = () => mount($("#view"), html`<div class="container section"><div class="loading"><span class="spinner"></span></div></div>`);
const page = (title, body, w = 1000) => mount($("#view"), html`<div class="container section" style="max-width:${w}px;margin-top:20px"><h1 class="mb">${title}</h1>${body}</div>`);
const TYPE = { topup: "เติมเงิน", purchase: "ซื้อสินค้า", refund: "คืนเงิน", checkin: "เช็คอินรายวัน", gacha: "ค่าสุ่มรางวัล", gacha_win: "รางวัลสุ่ม", referral: "โบนัสแนะนำเพื่อน", giftcode: "กิ๊ฟโค้ด", admin_add: "แอดมินเพิ่มเครดิต", admin_deduct: "แอดมินหักเครดิต", points_redeem: "แลกแต้ม" };
export const tierBadge = (t) => html`<span class="tier" style="background:${t.color}">${icon("crown", 13)} ${t.name}</span>`;

// ================= wallet =================
route("/wallet", need(async () => {
  loading();
  const [w] = await Promise.all([api.get("/me/wallet"), refreshMe()]);
  const u = state.user, t = u.tier;
  const prog = t.next ? Math.min(100, ((u.totalSpent - (state.boot.site.loyalty.tiers.find((x) => x.name === t.name)?.min || 0)) / (t.next.min - (state.boot.site.loyalty.tiers.find((x) => x.name === t.name)?.min || 0))) * 100) : 100;
  page(html`${icon("wallet", 26)} กระเป๋าเงิน`, html`
    <div class="grid g3 mb"><div class="card"><div class="muted small">เครดิตคงเหลือ</div><div style="font-size:2rem;font-weight:700">${baht(w.balance)}</div><a class="btn accent mt-s" href="/topup">${icon("plus", 16)} เติมเงิน</a></div>
      <div class="card"><div class="muted small">แต้มสะสม</div><div style="font-size:2rem;font-weight:700">${num(w.points)}</div><a class="btn mt-s" href="/rewards">แลกแต้ม / สุ่มรางวัล</a></div>
      <div class="card"><div class="row between"><span class="muted small">ระดับสมาชิก</span>${tierBadge(t)}</div><div class="progress mt-s"><i style="width:${prog}%"></i></div>
        <div class="small muted mt-s">${t.next ? `อีก ${baht(t.next.remaining)} ถึงระดับ ${t.next.name}` : "ระดับสูงสุดแล้ว"} · ส่วนลดปัจจุบัน ${t.discount}%</div></div></div>
    <div class="section-head"><h2>ประวัติธุรกรรม</h2></div>
    <div class="table-wrap"><table><thead><tr><th>วันที่</th><th>รายการ</th><th>หมายเหตุ</th><th class="num">จำนวน</th><th class="num">คงเหลือ</th></tr></thead><tbody>
      ${w.ledger.map((l) => html`<tr><td class="small muted">${dt(l.created_at)}</td><td>${TYPE[l.type] || l.type}</td><td class="small muted">${l.note || l.ref || ""}</td><td class="num ${l.amount >= 0 ? "up" : "down"}">${l.amount >= 0 ? "+" : ""}${baht(l.amount)}</td><td class="num">${baht(l.balance_after)}</td></tr>`)}
      ${!w.ledger.length ? html`<tr><td colspan="5"><div class="empty">ยังไม่มีธุรกรรม</div></td></tr>` : ""}</tbody></table></div>
    <div class="section-head mt-l"><h2>รายการเติมเงินล่าสุด</h2></div>
    <div class="table-wrap"><table><thead><tr><th>วันที่</th><th>รหัส</th><th>ช่องทาง</th><th class="num">ยอด</th><th>สถานะ</th></tr></thead><tbody>
      ${w.topups.map((t) => html`<tr><td class="small muted">${dt(t.created_at)}</td><td class="mono">${t.code}</td><td>${{ promptpay: "PromptPay", truemoney: "TrueMoney", giftcode: "กิ๊ฟโค้ด" }[t.channel] || t.channel}</td><td class="num">${baht(t.amount)}</td><td>${statusBadge(t.status)}${t.status === "rejected" && t.note ? html` <span class="xs muted">${t.note}</span>` : ""}</td></tr>`)}
      ${!w.topups.length ? html`<tr><td colspan="5"><div class="empty">ยังไม่มีรายการ</div></td></tr>` : ""}</tbody></table></div>`, 1100);
}));

// ================= topup =================
let tp = { tab: "promptpay", amount: 100, slip: null, info: null, qr: "", auto: null, autoAmt: 100 };
route("/topup", need(async () => {
  loading(); tp.info = await api.get("/topup/info");
  tp.tab = tp.info.promptpay ? "promptpay" : tp.info.truemoney ? "truemoney" : "gift"; tp.slip = null; tp.qr = ""; tp.auto = null; stopAuto(); drawTopup();
}));
function drawTopup() {
  const i = tp.info;
  const tabs = [i.promptpay && ["promptpay", "PromptPay / โอนเงิน", "qr"], i.truemoney && ["truemoney", "TrueMoney อั่งเปา", "gift"], ["gift", "กิ๊ฟโค้ด", "ticket"]].filter(Boolean);
  page(html`${icon("wallet", 26)} เติมเงิน`, html`<div class="grid" style="grid-template-columns:1.4fr 1fr;align-items:start" id="tp-grid">
    <div class="card"><div class="tabs mb">${tabs.map(([k, n, ic]) => html`<button class="tab ${tp.tab === k ? "on" : ""}" data-act="tp-tab" data-k="${k}">${icon(ic, 16)} ${n}</button>`)}</div>
      ${tp.tab === "promptpay" && i.auto ? autoBlock() : ""}
      ${tp.tab === "promptpay" ? html`<div class="stack" ${raw(i.auto ? 'hidden id="tp-manual"' : "")}>
        <div><span class="hint">เลือกจำนวนเงิน (ขั้นต่ำ ${baht(i.min)} สูงสุด ${baht(i.max)})</span><div class="chips mt-s">${[50, 100, 200, 300, 500, 1000].map((a) => html`<button class="chip ${tp.amount == a ? "on" : ""}" data-act="tp-amt" data-a="${a}">${baht(a)}</button>`)}</div></div>
        <label class="field"><span>หรือกรอกจำนวนเอง</span><input type="number" min="${i.min}" max="${i.max}" step="0.01" id="tp-amount" data-input="tp-amount" value="${tp.amount}"></label>
        <div class="center-t"><div class="qrbox" id="tp-qr"></div><div class="small muted mt-s">สแกนด้วยแอปธนาคาร · ยอด <b id="tp-amt-label"></b> · ผู้รับ ${i.promptpay.name || ""}</div></div>
        ${i.bank ? html`<div class="card flat small"><b>หรือโอนเข้าบัญชี</b><div>${i.bank.bankName}</div><div class="row gap-s"><span class="mono bold">${i.bank.accountNumber}</span><button class="icon-btn" data-act="copy" data-text="${i.bank.accountNumber}">${icon("copy", 15)}</button></div><div class="muted">${i.bank.accountName}</div></div>` : ""}
        <div><div class="bold mb" style="margin-bottom:6px">แนบสลิปการโอน</div>
          <label class="drop" id="tp-drop" for="tp-file">${tp.slip ? html`<img src="${tp.slip}" alt="สลิป">` : html`${icon("upload", 30)}<div>คลิกหรือลากไฟล์สลิปมาวางที่นี่</div><div class="hint">PNG / JPG ไม่เกิน 6MB</div>`}</label>
          <input type="file" id="tp-file" accept="image/*" class="hide" data-change="tp-file"></div>
        <label class="field"><span>เลขอ้างอิงในสลิป (ถ้ามี ช่วยให้ตรวจเร็วขึ้น)</span><input id="tp-ref" maxlength="60" placeholder="เช่น 2024xxxxxxxxxxxx"></label>
        <button class="btn primary lg" data-act="tp-submit" ${tp.slip ? "" : "disabled"} id="tp-submit">ส่งสลิปเพื่อเติมเงิน</button>
        <p class="hint">${i.slipAuto ? "ร้านเปิดตรวจสลิปอัตโนมัติ เครดิตเข้าทันทีเมื่อสลิปถูกต้อง" : "แอดมินจะตรวจสอบและเพิ่มเครดิตให้ภายในไม่กี่นาที"} · สลิปเดิมใช้ซ้ำไม่ได้</p></div>` : ""}
      ${tp.tab === "truemoney" ? html`<form class="stack" data-submit="tp-tm">
        <ol class="small muted" style="margin:0;padding-left:18px"><li>เปิดแอป TrueMoney Wallet → ส่งซองของขวัญ</li><li>ส่งให้เบอร์ <b class="mono">${i.truemoney?.phone}</b> (ตั้งผู้รับได้ 1 คน)</li><li>คัดลอกลิงก์ซองมาวางด้านล่าง</li></ol>
        <label class="field"><span>ลิงก์ซองอั่งเปา</span><input name="link" required placeholder="https://gift.truemoney.com/campaign/?v=..."></label>
        <label class="field"><span>ยอดในซอง (กรอกเมื่อระบบรับอัตโนมัติไม่พร้อม)</span><input name="amount" type="number" min="1" step="0.01" placeholder="เช่น 100"></label>
        <button class="btn primary lg">ยืนยันเติมเงิน</button></form>` : ""}
      ${tp.tab === "gift" ? html`<form class="stack" data-submit="tp-gift"><label class="field"><span>กิ๊ฟโค้ด</span><input name="code" required placeholder="เช่น GIFT-XXXXXXXX" style="text-transform:uppercase"></label><button class="btn primary lg">แลกกิ๊ฟโค้ด</button></form>` : ""}
    </div>
    <div class="stack"><div class="card accent"><div class="muted small">เครดิตปัจจุบัน</div><div style="font-size:1.8rem;font-weight:700">${baht(state.user.balance)}</div></div>
      <div class="card flat small stack-s"><b>${icon("info", 16)} ข้อควรทราบ</b><span class="muted">• เครดิตใช้ซื้อสินค้าในร้านเท่านั้น ไม่สามารถถอนเป็นเงินสดได้</span><span class="muted">• โอนตามยอดที่ระบุ และเก็บสลิปไว้จนกว่าจะได้รับเครดิต</span><span class="muted">• หากเติมแล้วเกิน 30 นาทีไม่ได้รับ ให้<a href="/tickets" style="text-decoration:underline">เปิดตั๋ว</a>พร้อมแนบสลิป</span></div></div></div>`, 1000);
  document.getElementById("tp-grid").style.gridTemplateColumns = innerWidth < 820 ? "1fr" : "1.4fr 1fr";
  if (tp.tab === "promptpay") drawQR();
  setupDrop();
}

// ---- auto top-up (unique satang QR; credited automatically when the bank notification arrives) ----
function autoBlock() {
  const i = tp.info, a = tp.auto;
  if (a && a.status === "approved") return html`<div class="card accent center-t stack"><div style="font-size:2.4rem">✅</div><b>เติมเงินสำเร็จ ${baht(a.amount)}</b><button class="btn" data-act="tp-auto-new">เติมอีกครั้ง</button></div>`;
  if (a && a.status === "pending") return html`<div class="stack center-t"><div class="qrbox" id="tp-auto-qr">${raw(qrSvg(promptPayPayload(i.promptpay.id, a.amount), { size: 230 }))}</div>
      <div>โอนให้ตรง <b style="font-size:1.5rem" class="mono">${baht(a.amount)}</b> <button class="icon-btn" data-act="copy" data-text="${a.amount.toFixed(2)}">${icon("copy", 15)}</button></div>
      <div class="hint">⚠️ ต้องโอน<b>ยอดนี้เป๊ะ รวมสตางค์</b> ระบบจึงจะรู้ว่าเป็นของคุณ · ผู้รับ ${i.promptpay.name || ""}</div>
      <div class="small"><span class="spinner" style="width:14px;height:14px"></span> กำลังรอรับยอดโอน… หมดเวลาใน <b id="tp-auto-left"></b></div>
      <button class="btn sm" data-act="tp-auto-new">ยกเลิก / เปลี่ยนยอด</button></div>`;
  return html`<div class="stack"><div class="row gap-s wrap"><span class="badge success">เติมอัตโนมัติ ไม่ต้องส่งสลิป</span></div>
      <div><span class="hint">เลือกจำนวนเงิน (บาท เต็มจำนวน ขั้นต่ำ ${baht(i.min)} สูงสุด ${baht(i.max)})</span><div class="chips mt-s">${[50, 100, 200, 300, 500, 1000].map((x) => html`<button class="chip ${tp.autoAmt == x ? "on" : ""}" data-act="tp-auto-amt" data-a="${x}">${baht(x)}</button>`)}</div></div>
      <label class="field"><span>หรือกรอกเอง</span><input type="number" min="${i.min}" max="${i.max}" step="1" id="tp-auto-amount" data-input="tp-auto-amount" value="${tp.autoAmt}"></label>
      <button class="btn primary lg" data-act="tp-auto-go">สร้าง QR เติมเงิน</button>
      <details><summary class="small muted" style="cursor:pointer">โอนไม่ได้/ต้องการส่งสลิปแทน</summary><div class="mt-s"><button class="btn sm" data-act="tp-manual-show">แสดงช่องส่งสลิป</button></div></details></div>`;
}
let autoTimer = null;
function stopAuto() { clearInterval(autoTimer); autoTimer = null; }
function startAutoPoll() {
  stopAuto();
  autoTimer = setInterval(async () => {
    if (!document.getElementById("tp-auto-left")) return stopAuto();
    const a = tp.auto; if (!a) return stopAuto();
    const left = Math.max(0, Math.floor((new Date(a.expiresAt) - Date.now()) / 1000));
    $("#tp-auto-left").textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    if (left <= 0) { tp.auto = null; stopAuto(); toast("QR หมดเวลาแล้ว กรุณาสร้างใหม่", "info"); return drawTopup(); }
    if (Date.now() - (a.lastPoll || 0) < 3500) return; a.lastPoll = Date.now();
    try {
      const r = await api.get("/topup/auto/" + a.code);
      if (r.status === "approved") { a.status = "approved"; stopAuto(); await refreshMe(); toast(`เติมเงิน ${baht(a.amount)} สำเร็จ`, "success", 5000); drawTopup(); }
      else if (r.status !== "pending") { tp.auto = null; stopAuto(); drawTopup(); }
    } catch {}
  }, 1000);
}
onMany({
  "tp-auto-amt": (el) => { tp.autoAmt = Number(el.dataset.a); $("#tp-auto-amount").value = tp.autoAmt; document.querySelectorAll("[data-act=tp-auto-amt]").forEach((c) => c.classList.toggle("on", c === el)); },
  "tp-auto-amount": (el) => { tp.autoAmt = el.value; document.querySelectorAll("[data-act=tp-auto-amt]").forEach((c) => c.classList.remove("on")); },
  "tp-auto-go": async (el) => {
    el.disabled = true;
    try { const r = await api.post("/topup/auto", { amount: Number(tp.autoAmt) }); tp.auto = { ...r, status: "pending" }; drawTopup(); startAutoPoll(); } finally { el.disabled = false; }
  },
  "tp-auto-new": () => { tp.auto = null; stopAuto(); drawTopup(); },
  "tp-manual-show": () => { const m = $("#tp-manual"); if (m) { m.hidden = false; m.scrollIntoView({ behavior: "smooth" }); } },
});
function drawQR() {
  const a = Number(tp.amount);
  const box = $("#tp-qr"); if (!box) return;
  if (!(a >= tp.info.min)) { box.innerHTML = `<div class="muted small" style="width:220px;padding:70px 10px">กรอกจำนวนเงินเพื่อสร้าง QR</div>`; $("#tp-amt-label").textContent = "-"; return; }
  tp.qr = promptPayPayload(tp.info.promptpay.id, a);
  box.innerHTML = qrSvg(tp.qr, { size: 220 }); $("#tp-amt-label").textContent = baht(a);
}
function setupDrop() {
  const d = $("#tp-drop"); if (!d) return;
  ["dragover", "dragenter"].forEach((e) => d.addEventListener(e, (ev) => { ev.preventDefault(); d.classList.add("over"); }));
  ["dragleave", "drop"].forEach((e) => d.addEventListener(e, () => d.classList.remove("over")));
  d.addEventListener("drop", (ev) => { ev.preventDefault(); const f = ev.dataTransfer.files[0]; if (f) pickSlip(f); });
}
async function pickSlip(file) {
  try { tp.slip = await readImage(file, { max: 1600 }); } catch (e) { return fail(e); }
  try { if ("BarcodeDetector" in window) { const bmp = await createImageBitmap(file); const r = await new BarcodeDetector({ formats: ["qr_code"] }).detect(bmp); tp.slipQr = r[0]?.rawValue || ""; } } catch { tp.slipQr = ""; }
  const keepAmt = $("#tp-amount")?.value, keepRef = $("#tp-ref")?.value; drawTopup(); if (keepAmt) $("#tp-amount").value = keepAmt; if (keepRef) $("#tp-ref").value = keepRef;
}
onMany({
  "tp-tab": (el) => { tp.tab = el.dataset.k; drawTopup(); },
  "tp-amt": (el) => { tp.amount = Number(el.dataset.a); $("#tp-amount").value = tp.amount; document.querySelectorAll("[data-act=tp-amt]").forEach((c) => c.classList.toggle("on", c === el)); drawQR(); },
  "tp-amount": (el) => { tp.amount = el.value; document.querySelectorAll("[data-act=tp-amt]").forEach((c) => c.classList.remove("on")); drawQR(); },
  "tp-file": (el) => el.files[0] && pickSlip(el.files[0]),
  "tp-submit": async (el) => {
    el.disabled = true;
    try {
      const r = await api.post("/topup/slip", { amount: Number(tp.amount), image: tp.slip, ref: $("#tp-ref").value, qr: tp.slipQr || "" });
      toast(r.message, r.status === "approved" ? "success" : "info", 6000); tp.slip = null; await refreshMe(); navigate("/wallet");
    } finally { el.disabled = false; }
  },
  "tp-tm": async (f, d) => { const r = await api.post("/topup/truemoney", d); toast(r.message, r.status === "approved" ? "success" : "info", 6000); await refreshMe(); navigate("/wallet"); },
  "tp-gift": async (f, d) => { const r = await api.post("/topup/redeem", d); toast(`ได้รับเครดิต ${baht(r.amount)}`, "gift", 5000); await refreshMe(); navigate("/wallet"); },
});

// ================= orders =================
route("/orders", need(async () => {
  loading(); const r = await api.get("/me/orders?limit=50");
  page(html`${icon("receipt", 26)} ประวัติการสั่งซื้อ`, r.orders.length ? html`<div class="stack">${r.orders.map((o) => html`<div class="card"><div class="row between wrap gap"><div><b class="mono">${o.code}</b> ${statusBadge(o.status)}<div class="small muted">${dt(o.createdAt)}${o.couponCode ? ` · โค้ด ${o.couponCode}` : ""}</div></div>
      <div class="right"><b style="font-size:1.1rem">${baht(o.total)}</b><div class="row gap-s end"><button class="btn sm ghost" data-act="ord-dl" data-code="${o.code}">${icon("download", 14)} .txt</button></div></div></div>
      <div class="divider"></div><div class="stack">${o.items.map((i) => html`<div><div class="row between wrap gap-s"><span class="small bold">${i.name} ${i.refunded ? html`<span class="badge danger">คืนเงินแล้ว</span>` : ""}${i.replaced ? html`<span class="badge info">เปลี่ยนให้แล้ว</span>` : ""}</span>
        <span class="row gap-s">${!i.refunded && i.claimable ? html`<button class="btn sm" data-act="ord-claim" data-code="${o.code}" data-item="${i.id}" data-name="${i.name}">${icon("shield", 14)} แจ้งปัญหา/เคลม</button>` : ""}<a class="btn sm ghost" href="/product/${i.productId}">${icon("star0", 14)} รีวิว</a></span></div>
        ${i.secret ? html`<div class="secret mt-s"><span>${i.secret}</span><button class="icon-btn" data-act="copy" data-text="${i.secret}" aria-label="คัดลอก">${icon("copy", 16)}</button></div>` : ""}
        ${!i.refunded && i.claimable ? html`<div class="xs muted mt-s">รับประกันถึง ${dt(i.claimUntil)}</div>` : ""}</div>`)}</div></div>`)}</div>` :
    html`<div class="empty card">${icon("receipt", 40)}<p>ยังไม่มีคำสั่งซื้อ</p><a class="btn primary mt" href="/shop">เริ่มเลือกซื้อสินค้า</a></div>`);
  window.__orders = r.orders;
}));
onMany({
  "ord-dl": (el) => { const o = window.__orders.find((x) => x.code === el.dataset.code); download(o.code + ".txt", `ออเดอร์ ${o.code}\nวันที่ ${dt(o.createdAt)}\nยอดชำระ ${o.total} บาท\n\n` + o.items.filter((i) => i.secret).map((i) => `${i.name}\n${i.secret}`).join("\n\n")); },
  "ord-claim": (el) => {
    const m = modal(html`<form class="stack" data-submit="ord-claim-send"><div class="card flat small">${el.dataset.name}<div class="muted">ออเดอร์ ${el.dataset.code}</div></div>
      <label class="field"><span>อธิบายปัญหาที่พบ (เช่น รหัสผ่านผิด, ไอดีโดนแบน, เข้าไม่ได้)</span><textarea name="reason" required minlength="5" rows="5" maxlength="1000"></textarea></label>
      <p class="hint">แนะนำให้แนบคลิปหลักฐานเป็นลิงก์ในตั๋วภายหลัง ทีมงานจะตรวจสอบและเปลี่ยนรหัสให้หรือคืนเครดิต</p><button class="btn primary">ส่งเรื่องเคลม</button></form>`, { title: "แจ้งปัญหา / เคลมสินค้า", size: "sm" });
    on("ord-claim-send", async (f, d) => { const r = await api.post(`/orders/${el.dataset.code}/claim`, { itemId: Number(el.dataset.item), reason: d.reason }); m.close(); toast("ส่งเรื่องเคลมแล้ว", "success"); navigate("/tickets/" + r.code); });
  },
});

// ================= tickets =================
route("/tickets", need(async () => {
  loading(); const r = await api.get("/tickets");
  page(html`${icon("ticket", 26)} แจ้งปัญหา / ตั๋วของฉัน`, html`<div class="grid" style="grid-template-columns:1fr 1.3fr;align-items:start" id="tk-grid">
    <form class="card stack" data-submit="tk-new"><b>เปิดตั๋วใหม่</b><label class="field"><span>ประเภท</span><select name="category"><option value="general">สอบถามทั่วไป</option><option value="payment">ปัญหาการเติมเงิน</option><option value="claim">เคลมสินค้า</option></select></label>
      <label class="field"><span>หัวข้อ</span><input name="subject" required maxlength="120"></label><label class="field"><span>รายละเอียด</span><textarea name="message" rows="5" required maxlength="3000"></textarea></label><button class="btn primary">ส่งตั๋ว</button></form>
    <div class="stack">${r.tickets.map((t) => html`<a class="card tight row between" href="/tickets/${t.code}"><div><b>${t.subject}</b><div class="xs muted mono">${t.code}${t.order_code ? " · " + t.order_code : ""} · ${ago(t.updated_at)}</div></div>${statusBadge(t.status)}</a>`)}
      ${!r.tickets.length ? html`<div class="empty card">ยังไม่มีตั๋ว</div>` : ""}</div></div>`, 1100);
  document.getElementById("tk-grid").style.gridTemplateColumns = innerWidth < 820 ? "1fr" : "1fr 1.3fr";
}));
on("tk-new", async (f, d) => { const r = await api.post("/tickets", d); toast("เปิดตั๋วแล้ว ทีมงานจะตอบกลับโดยเร็ว", "success"); navigate("/tickets/" + r.code); });
route("/tickets/:code", need(async ({ params }) => {
  loading(); const r = await api.get("/tickets/" + params.code);
  page(html`${r.ticket.subject}`, html`<div class="row gap wrap mb">${statusBadge(r.ticket.status)}<span class="mono small muted">${r.ticket.code}</span>${r.ticket.order_code ? html`<span class="badge">${r.ticket.order_code}</span>` : ""}<a class="btn sm ghost" href="/tickets">← ทั้งหมด</a></div>
    <div class="card"><div class="timeline">${r.messages.map((m) => html`<div class="msg ${m.sender === "user" ? "me" : "them"}">${m.sender === "staff" ? html`<b class="small">ทีมงาน</b><br>` : ""}${m.body}<small>${dt(m.created_at)}</small></div>`)}</div>
    ${r.ticket.status !== "closed" ? html`<form class="mt stack" data-submit="tk-reply" data-code="${r.ticket.code}"><textarea name="message" rows="3" required placeholder="พิมพ์ข้อความ..."></textarea><div class="row between"><button type="button" class="btn sm" data-act="tk-close" data-code="${r.ticket.code}">ปิดตั๋ว</button><button class="btn primary">ส่งข้อความ</button></div></form>` : html`<p class="muted small mt">ตั๋วนี้ปิดแล้ว</p>`}</div>`, 760);
}));
on("tk-reply", async (f, d) => { await api.post(`/tickets/${f.dataset.code}/reply`, d); render(); });
on("tk-close", async (el) => { if (await confirmBox("ปิดตั๋วนี้?")) { await api.post(`/tickets/${el.dataset.code}/close`); render(); } });

// ================= notifications =================
route("/notifications", need(async () => {
  loading(); const r = await api.get("/notifications");
  await api.post("/notifications/read"); state.unread = 0; window.dispatchEvent(new Event("gh:user"));
  const ic = { order: "receipt", wallet: "wallet", ticket: "ticket", restock: "box", broadcast: "megaphone" };
  page(html`${icon("bell", 26)} การแจ้งเตือน`, r.items.length ? html`<div class="stack">${r.items.map((n) => html`<a class="card tight row gap" href="${n.link || "#"}" style="${n.read ? "opacity:.65" : ""}"><span class="feature"><span class="ico">${icon(ic[n.kind] || "bell", 20)}</span></span><div class="grow"><b>${n.title}</b><div class="small muted">${n.body}</div></div><span class="xs muted">${ago(n.created_at)}</span></a>`)}</div>` : html`<div class="empty card">${icon("bell", 40)}<p>ยังไม่มีการแจ้งเตือน</p></div>`, 760);
}));

// ================= profile =================
route("/profile", need(async () => {
  loading(); await refreshMe(); const u = state.user;
  page(html`${icon("user", 26)} โปรไฟล์ของฉัน`, html`<div class="grid g2" style="align-items:start">
    <div class="stack"><div class="card"><div class="row gap"><div class="feature"><span class="ico" style="width:56px;height:56px;font-size:1.4rem;font-weight:700">${u.username[0].toUpperCase()}</span></div><div><h2>${u.username}</h2>${tierBadge(u.tier)}<div class="xs muted mt-s">สมัครเมื่อ ${dt(u.createdAt)}</div></div></div>
      <div class="divider"></div><form class="input-group" data-submit="pf-email"><input name="email" type="email" placeholder="อีเมล" value="${u.email || ""}"><button class="btn">บันทึก</button></form></div>
      <div class="card stack"><b>${icon("lock", 16)} เปลี่ยนรหัสผ่าน</b><form class="stack" data-submit="pf-pass"><input name="current" type="password" placeholder="รหัสผ่านปัจจุบัน" required autocomplete="current-password"><input name="password" type="password" placeholder="รหัสผ่านใหม่ (8 ตัวขึ้นไป)" minlength="8" required autocomplete="new-password"><button class="btn primary">เปลี่ยนรหัสผ่าน</button></form></div></div>
    <div class="stack"><div class="card stack"><div class="row between"><b>${icon("shield", 16)} ยืนยันตัวตน 2 ชั้น (2FA)</b>${u.totpEnabled ? html`<span class="badge success">เปิดอยู่</span>` : html`<span class="badge">ปิดอยู่</span>`}</div>
      <p class="small muted">เพิ่มความปลอดภัยด้วยรหัส 6 หลักจากแอป Google Authenticator / Authy ทุกครั้งที่เข้าสู่ระบบ</p>
      ${u.totpEnabled ? html`<button class="btn danger" data-act="pf-2fa-off">ปิด 2FA</button>` : html`<button class="btn primary" data-act="pf-2fa-on">ตั้งค่า 2FA</button>`}</div>
      <div class="card"><b>เมนูลัด</b><div class="grid g2 mt-s"><a class="btn" href="/orders">${icon("receipt", 16)} คำสั่งซื้อ</a><a class="btn" href="/wallet">${icon("wallet", 16)} กระเป๋า</a><a class="btn" href="/rewards">${icon("gift", 16)} รางวัล</a><a class="btn" href="/favorites">${icon("heart", 16)} โปรด</a></div></div></div></div>`, 1000);
}));
onMany({
  "pf-email": async (f, d) => { await api.post("/me/email", d); toast("บันทึกอีเมลแล้ว", "success"); },
  "pf-pass": async (f, d) => { const r = await api.post("/me/password", d); store.setToken(r.token); f.reset(); toast("เปลี่ยนรหัสผ่านแล้ว (อุปกรณ์อื่นจะถูกออกจากระบบ)", "success"); await refreshMe(); },
  "pf-2fa-on": async () => {
    const s = await api.post("/me/2fa/setup");
    const m = modal(html`<div class="stack center-t"><p class="small muted">สแกน QR ด้วยแอป Authenticator แล้วกรอกรหัส 6 หลักเพื่อยืนยัน</p><div class="qrbox" style="margin:auto">${raw(qrSvg(s.uri, { size: 200 }))}</div>
      <div class="small">หรือกรอกรหัสลับเอง: <span class="mono bold">${s.secret}</span></div><form class="input-group" data-submit="pf-2fa-enable"><input name="code" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" required placeholder="000000"><button class="btn primary">ยืนยัน</button></form></div>`, { title: "ตั้งค่า 2FA", size: "sm" });
    on("pf-2fa-enable", async (f, d) => { await api.post("/me/2fa/enable", d); m.close(); toast("เปิดใช้ 2FA แล้ว", "success"); await refreshMe(); render(); });
  },
  "pf-2fa-off": () => {
    const m = modal(html`<form class="stack" data-submit="pf-2fa-disable"><input name="password" type="password" required placeholder="รหัสผ่าน"><input name="code" inputmode="numeric" maxlength="6" required placeholder="รหัส 2FA"><button class="btn danger">ปิด 2FA</button></form>`, { title: "ปิด 2FA", size: "sm" });
    on("pf-2fa-disable", async (f, d) => { await api.post("/me/2fa/disable", d); m.close(); toast("ปิด 2FA แล้ว", "success"); await refreshMe(); render(); });
  },
});
