import { api, state, html, icon, mount, $, $$, onMany, toast, fail, confirmBox, readImage, download, dt, ago, num, esc } from "../lib.js";
import { head, field, toggle, table, formModal, formData, money, tabs, loadingBox } from "./ui.js";

let key = "content", ctab = "banners", stab = "store", ltab = "audit", S = null, items = [];
export async function render(k) { key = k; ({ content: drawContent, gacha: drawGacha, broadcast: drawBroadcast, settings: drawSettings, logs: drawLogs })[k](); }
const closeAll = () => $$(".modal-wrap").forEach((w) => w.remove());

// ---------- content ----------
const CT = {
  banners: { t: "แบนเนอร์", cols: [["image", "รูป"], ["title", "หัวข้อ"], ["link", "ลิงก์"]], form: (r = {}) => html`${field("หัวข้อ", "title", r.title, { required: true })}${field("คำโปรย", "subtitle", r.subtitle || "")}${field("รูป (URL)", "image", r.image || "")}<label class="btn">อัปโหลดรูป<input type="file" accept="image/*" data-change="up-to" data-target="image" hidden></label>${field("ลิงก์เมื่อคลิก", "link", r.link || "", { ph: "/shop" })}${field("ลำดับ", "sort", r.sort ?? 0, { type: "number" })}${toggle("แสดง", "active", r.active ?? true)}` },
  shortcuts: { t: "ทางลัด", cols: [["title", "ชื่อ"], ["description", "คำอธิบาย"], ["icon", "ไอคอน"]], form: (r = {}) => html`${field("ชื่อ", "title", r.title, { required: true })}${field("คำอธิบาย", "description", r.description || "")}${field("ไอคอน (เช่น store, wallet, gift, star)", "icon", r.icon || "store")}${field("ลำดับ", "sort", r.sort ?? 0, { type: "number" })}` },
  faqs: { t: "คำถามที่พบบ่อย", cols: [["question", "คำถาม"], ["answer", "คำตอบ"]], form: (r = {}) => html`${field("คำถาม", "question", r.question, { required: true })}${field("คำตอบ", "answer", r.answer || "", { type: "textarea", rows: 4 })}${field("ลำดับ", "sort", r.sort ?? 0, { type: "number" })}` },
};
async function drawContent() {
  items = (await api.get("/admin/" + ctab)).items; const c = CT[ctab];
  mount($("#aview"), html`${head("เนื้อหาหน้าร้าน", "แบนเนอร์ ทางลัด และ FAQ", html`<button class="btn" data-act="ct-ai">${icon("robot", 14)} AI คิดข้อความแบนเนอร์</button><button class="btn primary" data-act="ct-new">${icon("plus", 16)} เพิ่ม${c.t}</button>`)}
    ${tabs(Object.entries(CT).map(([k, v]) => [k, v.t]), ctab, "ct-tab")}
    <div class="card">${table([...c.cols.map(([k, h]) => ({ h, f: (r) => k === "image" ? (r.image ? html`<img src="${r.image}" alt="" style="height:40px;border-radius:6px">` : "-") : html`<span class="small">${String(r[k] ?? "").slice(0, 90)}</span>` })), { h: "", f: (r) => html`<div class="row gap-s"><button class="btn sm" data-act="ct-edit" data-id="${r.id}">${icon("edit", 14)}</button><button class="btn sm danger" data-act="ct-del" data-id="${r.id}">${icon("trash", 14)}</button></div>` }], items, { empty: "ยังไม่มีข้อมูล" })}</div>`);
}
// ---------- gacha ----------
async function drawGacha() {
  items = (await api.get("/admin/gacha")).items; const total = items.filter((r) => r.active).reduce((s, r) => s + r.chance, 0);
  mount($("#aview"), html`${head("สุ่มรางวัล (Gacha)", `โอกาสรวม ${total}% — ระบบสุ่มฝั่งเซิร์ฟเวอร์ ตามน้ำหนักที่ตั้ง`, html`<button class="btn primary" data-act="g-new">${icon("plus", 16)} เพิ่มรางวัล</button>`)}
    <div class="card">${table([{ h: "รางวัล", f: (r) => html`<b>${r.label}</b>` }, { h: "ชนิด", f: (r) => ({ credit: "เครดิต", points: "แต้ม", coupon: "คูปอง", none: "ไม่ได้รางวัล" })[r.type] }, { h: "มูลค่า", cls: "num", f: (r) => r.value }, { h: "โอกาส (น้ำหนัก)", cls: "num", f: (r) => r.chance }, { h: "เปิด", f: (r) => r.active ? "✓" : "-" }, { h: "", f: (r) => html`<div class="row gap-s"><button class="btn sm" data-act="g-edit" data-id="${r.id}">${icon("edit", 14)}</button><button class="btn sm danger" data-act="g-del" data-id="${r.id}">${icon("trash", 14)}</button></div>` }], items)}</div>
    <p class="hint mt-s">ค่าใช้จ่ายต่อสปิน ตั้งได้ที่ ตั้งค่าร้าน → ฟีเจอร์ · ควรให้มูลค่าที่คาดหวังต่ำกว่าราคาสปิน</p>`);
}
const gForm = (r = {}) => html`${field("ชื่อรางวัล", "label", r.label, { required: true })}${field("ชนิด", "type", r.type || "credit", { type: "select", options: [["credit", "เครดิต (฿)"], ["points", "แต้ม"], ["none", "ไม่ได้รางวัล"]] })}${field("มูลค่า", "value", r.value ?? 0, { type: "number", step: "0.01" })}${field("น้ำหนักโอกาส", "chance", r.chance ?? 10, { type: "number", step: "0.1", min: 0 })}${toggle("เปิดใช้", "active", r.active ?? true)}`;
// ---------- broadcast ----------
function drawBroadcast() {
  mount($("#aview"), html`${head("ส่งประกาศถึงสมาชิกทุกคน", "ขึ้นในกระดิ่งแจ้งเตือน + โทสต์ทันทีสำหรับคนที่ออนไลน์")}
    <form class="card stack" data-submit="bc-send" style="max-width:640px">${field("หัวข้อ", "title", "", { required: true, maxlength: 100 })}${field("ข้อความ", "body", "", { type: "textarea", rows: 3, maxlength: 400 })}${field("ลิงก์ (ไม่บังคับ)", "link", "", { ph: "/shop" })}
    <div class="row gap"><button class="btn primary">${icon("megaphone", 16)} ส่งประกาศ</button><button type="button" class="btn" data-act="bc-ai">${icon("robot", 14)} AI ช่วยเขียน</button></div></form>`);
}
// ---------- settings ----------
const g = (o, p) => p.split(".").reduce((a, k) => a?.[k], o);
const I = (label, path, o = {}) => field(label, path, g(S.site, path) ?? "", o);
const T = (label, path, hint) => toggle(label, path, !!g(S.site, path), hint);
const SEC = (label, k, o = {}) => field(label, "sec." + k, S.secrets[k] || "", o);
async function drawSettings() {
  if (!S) S = await api.get("/admin/settings");
  const pages = {
    store: () => html`<div class="row gap-s wrap">${[["หมึกแดง (ค่าเริ่มต้น)", "#2a0f0a", "#c1121f"], ["ครามทอง", "#0f1b3d", "#c8962e"], ["หยกเขียว", "#0e2a22", "#16a34a"], ["ม่วงราตรี", "#1e1038", "#7c3aed"], ["ฟ้าสดใส", "#111827", "#2563eb"]].map(([n, p1, a]) => html`<button type="button" class="preset" data-act="s-preset" data-p="${p1}" data-a="${a}"><i style="background:${a}"></i>${n}</button>`)}</div>
      <div class="grid g2">${I("ชื่อร้าน", "storeName")}${I("ที่อยู่เว็บ (ใช้สร้างปุ่มอนุมัติในแชท Discord)", "siteUrl", { ph: "https://shop.example.com" })}${I("สโลแกน", "tagline")}<div class="span2">${I("ข้อความต้อนรับ (Hero)", "heroTitle")}</div><div class="span2">${I("คำอธิบายร้าน", "description", { type: "textarea", rows: 2 })}</div>${I("โลโก้ (URL)", "logoUrl")}${I("ข้อความประกาศ", "announcement")}${I("สีหลัก", "primaryColor", { type: "color" })}${I("สีเน้น", "accentColor", { type: "color" })}</div>
      ${T("แสดงแถบประกาศ", "showAnnouncement")}${T("โหมดปิดปรับปรุงร้าน", "maintenanceMode", "ลูกค้าจะเข้าไม่ได้ (แอดมินเข้าได้)")}${I("ข้อความตอนปิดปรับปรุง", "maintenanceMessage")}
      <h4 class="mt">ป๊อปอัปโปรโมชัน (เด้งตอนเข้าเว็บ ครั้งเดียวต่อเครื่อง)</h4>${T("เปิดป๊อปอัป", "popup.enabled", "เปลี่ยนข้อความแล้วลูกค้าจะเห็นอีกครั้งอัตโนมัติ")}<div class="grid g2">${I("หัวข้อ", "popup.title")}${I("ปุ่ม", "popup.buttonText")}<div class="span2">${I("ข้อความ", "popup.body", { type: "textarea", rows: 2 })}</div>${I("รูป (URL)", "popup.image")}${I("ลิงก์ปุ่ม", "popup.link", { ph: "/shop" })}</div>
      <h4 class="mt">ช่องทางติดต่อ</h4><div class="grid g2">${["discord", "facebook", "instagram", "line", "telegram", "email"].map((c) => I(c, "contacts." + c))}</div>`,
    pay: () => html`<h4>บัญชีธนาคาร / พร้อมเพย์</h4><div class="grid g2">${I("ธนาคาร", "bank.bankName")}${I("เลขบัญชี", "bank.accountNumber")}${I("ชื่อบัญชี", "bank.accountName")}${I("เลขพร้อมเพย์ (เบอร์/บัตร ปชช.)", "bank.promptpayId")}</div>${T("เปิดพร้อมเพย์ QR", "bank.promptpayEnabled")}${T("เปิดรับสลิปโอนเงิน", "bank.slipEnabled")}
      <h4 class="mt">🤝 อนุมัติสลิปอัตโนมัติสำหรับลูกค้าประจำ (ไม่ต้องมี SlipOK)</h4>
      <p class="hint">⚠️ ไม่ใช่การพิสูจน์ว่าเงินเข้าจริง (สลิปปลอมผ่านได้) แต่จำกัดความเสี่ยง: เฉพาะลูกค้าที่เคยเติมสำเร็จที่แอดมิน/ธนาคารยืนยันแล้ว ยอดไม่เกินที่กำหนด และไม่เกินเพดานต่อวัน — เกินกว่านี้เข้าคิวให้ตรวจเอง</p>
      ${T("เปิดอนุมัติอัตโนมัติ", "bank.trust.enabled")}<div class="grid g2">${I("เคยเติมสำเร็จ (ที่ยืนยันแล้ว) อย่างน้อย กี่ครั้ง", "bank.trust.minApproved", { type: "number" })}${I("ยอดสูงสุดต่อครั้ง (฿)", "bank.trust.maxAmount", { type: "number" })}${I("เพดานต่อคนต่อวัน (฿)", "bank.trust.dailyCap", { type: "number" })}${I("คะแนนความเสี่ยงสูงสุด (0-100)", "bank.trust.maxRisk", { type: "number" })}</div>
      <h4 class="mt">⚡ เติมเงินอัตโนมัติ (ไม่ต้องใช้ SlipOK / ฟรี)</h4>
      <p class="hint">ลูกค้าได้ QR ที่ยอดมีเศษสตางค์ไม่ซ้ำ → โทรศัพท์ของคุณส่ง SMS/แจ้งเตือน "เงินเข้า" จากธนาคารมาที่เว็บ → ระบบจับคู่ยอดและเติมเครดิตให้ทันที</p>
      ${T("เปิดเติมเงินอัตโนมัติ", "bank.autoMatch", "ต้องตั้งเลขพร้อมเพย์ และสร้างคีย์ด้านล่างก่อน")}${I("QR หมดอายุภายใน (นาที)", "bank.autoMinutes", { type: "number", min: 5, max: 240 })}
      <div id="bankhook" class="card flat stack-s"><span class="spinner"></span></div>
      <h4 class="mt">TrueMoney อั่งเปา</h4><div class="grid g2">${I("เบอร์รับอั่งเปา", "truemoney.phone")}</div>${T("เปิดรับ TrueMoney", "truemoney.enabled")}
      <h4 class="mt">ตรวจสลิปอัตโนมัติ (SlipOK)</h4><div class="grid g2">${SEC("SlipOK API URL", "slipokUrl")}${SEC("SlipOK API Key", "slipokKey", { type: "password" })}${SEC("TrueMoney API URL (ถ้ามี)", "truemoneyApiUrl")}</div><p class="hint">ไม่ตั้งค่า = สลิปเข้าคิวให้แอดมินตรวจเอง</p>
      <h4 class="mt">ขีดจำกัดและค่าธรรมเนียม</h4><div class="grid g2">${I("เติมขั้นต่ำ", "topup.min", { type: "number" })}${I("เติมสูงสุด", "topup.max", { type: "number" })}${I("ค่าธรรมเนียมซื้อ (%)", "fee.percent", { type: "number", step: "0.1" })}</div>${T("เปิดค่าธรรมเนียม", "fee.enabled")}`,
    notify: () => html`<h4>Discord</h4>${SEC("Discord Webhook URL", "discordWebhook")}<p class="hint">เมื่อมีคนส่งสลิป แจ้งเตือนจะมีรูปสลิป + ลิงก์ "อนุมัติ / ปฏิเสธ" กดจากมือถือได้เลย (ลิงก์หมดอายุ 24 ชม. ต้องตั้ง "ที่อยู่เว็บ" ที่แท็บร้านค้าก่อน — ใครเข้าแชทนี้ได้ก็อนุมัติได้ ควรเป็นห้องส่วนตัวของแอดมิน)</p><h4 class="mt">Telegram</h4><div class="grid g2">${SEC("Bot Token", "telegramBotToken")}${SEC("Chat ID", "telegramChatId")}</div>
      <h4 class="mt">แจ้งเตือนเมื่อ</h4>${[["purchase", "มีคำสั่งซื้อ"], ["topup", "มีรายการเติมเงิน"], ["lowStock", "สต็อกใกล้หมด"], ["ticket", "มีตั๋วใหม่"], ["newUser", "มีสมาชิกใหม่"], ["dailySummary", "สรุปยอดประจำวัน"]].map(([k, t]) => T(t, "notify." + k))}
      <div class="row gap mt"><button type="button" class="btn" data-act="s-notify">${icon("bell", 14)} ส่งข้อความทดสอบ</button><button type="button" class="btn" data-act="s-wlogs">ดูประวัติการส่ง</button></div>`,
    feat: () => html`<h4>เปิด/ปิดฟีเจอร์</h4><div class="grid g2">${[["gacha", "สุ่มรางวัล"], ["checkin", "เช็คอินรายวัน"], ["reviews", "รีวิว"], ["tickets", "ตั๋วแจ้งปัญหา"], ["referral", "ชวนเพื่อน"], ["favorites", "รายการโปรด"], ["assistant", "แชทผู้ช่วย AI"], ["liveToast", "แจ้งเตือนยอดขายสด"], ["flashSale", "แฟลชเซลล์"]].map(([k, t]) => T(t, "features." + k))}</div>
      <h4 class="mt">รางวัลต่างๆ</h4><div class="grid g3">${I("เช็คอิน: เครดิต/วัน", "checkin.reward", { type: "number", step: "0.5" })}${I("โบนัสต่อเนื่อง", "checkin.streakBonus", { type: "number" })}${I("ครบกี่วัน", "checkin.streakDays", { type: "number" })}${I("ราคาสุ่ม (฿)", "gacha.price", { type: "number" })}${I("ชวนเพื่อน: โบนัส (฿)", "referral.bonus", { type: "number" })}${I("ชวนเพื่อน: ซื้อขั้นต่ำ", "referral.minOrder", { type: "number" })}${I("แคชแบ็ก (%) เป็นแต้ม", "loyalty.cashbackPercent", { type: "number", step: "0.1" })}</div>${T("สุ่มฟรีวันละครั้ง", "gacha.freeDaily")}
      <h4 class="mt">ระดับสมาชิก (Tier)</h4>${(S.site.loyalty.tiers || []).map((t, i) => html`<div class="grid g4 g-keep2">${I("ชื่อ", `loyalty.tiers.${i}.name`)}${I("ยอดซื้อสะสมขั้นต่ำ", `loyalty.tiers.${i}.min`, { type: "number" })}${I("ส่วนลด %", `loyalty.tiers.${i}.discount`, { type: "number", step: "0.5" })}${I("สี", `loyalty.tiers.${i}.color`, { type: "color" })}</div>`)}`,
    terms: () => I("ข้อกำหนดและเงื่อนไขการใช้งาน", "terms", { type: "textarea", rows: 14 }),
  };
  mount($("#aview"), html`${head("ตั้งค่าร้าน")}${tabs([["store", "ร้านค้า"], ["pay", "การชำระเงิน"], ["notify", "แจ้งเตือน"], ["feat", "ฟีเจอร์/ระดับสมาชิก"], ["terms", "ข้อกำหนด"]], stab, "s-tab")}
    <form class="card stack" data-submit="s-save" id="sform">${pages[stab]()}<div><button class="btn primary">${icon("check", 16)} บันทึกการตั้งค่า</button></div></form>`);
  if (stab === "pay") drawHook(await api.get("/admin/bank-hook"));
}
function drawHook(h) {
  const box = $("#bankhook"); if (!box) return;
  const url = `${location.origin}${h.path}`;
  box.innerHTML = h.hasKey ? html`<b>ตั้งค่าแอปส่งต่อ SMS ในมือถือ</b>
    <div class="small">URL (POST): <code style="word-break:break-all">${url}</code> <button type="button" class="btn sm" data-act="copy" data-text="${url}">คัดลอก</button></div>
    <div class="small">คีย์ (Header <code>x-webhook-key</code> หรือ <code>?key=</code>): <code style="word-break:break-all">${h.key}</code> <button type="button" class="btn sm" data-act="copy" data-text="${h.key}">คัดลอก</button></div>
    <details class="small"><summary style="cursor:pointer">วิธีตั้งค่า (Android)</summary><ol style="padding-left:18px;margin:6px 0">
      <li>เปิดการแจ้งเตือน SMS/แอปธนาคาร (เช่น K PLUS, SCB Easy) ของบัญชีที่รับเงิน</li>
      <li>ติดตั้งแอปส่งต่อ SMS ที่ส่ง HTTP POST ได้ เช่น <i>SMS Forwarder</i>, <i>MacroDroid</i>, <i>Tasker</i></li>
      <li>ตั้งกฎ: เมื่อได้รับ SMS จากธนาคาร → ส่ง POST ไปที่ URL ด้านบน เนื้อหา <code>{"text":"[ข้อความ SMS]"}</code> หรือส่งเป็นข้อความล้วนก็ได้ พร้อมใส่คีย์</li>
      <li>ลองโอนยอดเล็กๆ (เช่น 10 บาท) เข้าบัญชีตัวเองด้วย QR ในหน้าเติมเงิน เพื่อทดสอบ</li></ol>
      <p class="hint">ระบบรับเฉพาะข้อความ "เงินเข้า" และข้ามข้อความโอนออก/ยอดคงเหลือ · ข้อความซ้ำใน 2 นาทีจะไม่เติมซ้ำ · ยอดที่จับคู่ไม่ได้จะขึ้นในหน้า "เติมเงิน → รายการจากธนาคาร"</p></details>
    <button type="button" class="btn sm" data-act="bh-regen">สร้างคีย์ใหม่ (คีย์เดิมจะใช้ไม่ได้)</button>`.s
    : html`<p class="small">ยังไม่มีคีย์ — สร้างคีย์เพื่อเปิดใช้เติมเงินอัตโนมัติ</p><button type="button" class="btn primary sm" data-act="bh-regen">สร้างคีย์</button>`.s;
}
function collect(f) {
  const site = {}, secrets = {};
  for (const el of f.elements) {
    if (!el.name) continue;
    let v = el.type === "checkbox" ? el.checked : el.type === "number" ? (el.value === "" ? 0 : Number(el.value)) : el.value;
    if (el.name.startsWith("sec.")) { secrets[el.name.slice(4)] = v; continue; }
    const parts = el.name.split("."); let o = site;
    parts.forEach((p, i) => { if (i === parts.length - 1) o[p] = v; else { const nextIdx = /^\d+$/.test(parts[i + 1]); o = o[p] ??= nextIdx ? [] : {}; } });
  }
  // tiers array: keep untouched indexes from current settings
  if (site.loyalty?.tiers) site.loyalty.tiers = S.site.loyalty.tiers.map((t, i) => ({ ...t, ...(site.loyalty.tiers[i] || {}) }));
  return { site, secrets };
}
// ---------- logs ----------
async function drawLogs() {
  mount($("#aview"), html`${head("บันทึกและสำรองข้อมูล", "", html`<button class="btn primary" data-act="backup">${icon("db", 16)} ดาวน์โหลดสำรองข้อมูล (.db)</button>`)}${tabs([["audit", "การกระทำของทีมงาน"], ["sec", "ความปลอดภัย/ล็อกอิน"], ["backup", "สำรองข้อมูล"], ["ledger", "ส่งออกข้อมูล"]], ltab, "l-tab")}<div id="lbody">${loadingBox()}</div>`);
  const b = $("#lbody");
  if (ltab === "audit") { const r = await api.get("/admin/audit"); b.innerHTML = html`<div class="card">${table([{ h: "เวลา", f: (l) => dt(l.created_at) }, { h: "ผู้ทำ", f: (l) => html`${l.actor_name} <span class="badge">${l.via}</span>` }, { h: "การกระทำ", f: (l) => l.action }, { h: "เป้าหมาย", f: (l) => l.target }, { h: "รายละเอียด", f: (l) => html`<span class="xs muted">${String(l.detail || "").slice(0, 120)}</span>` }], r.logs)}</div>`.s; }
  else if (ltab === "sec") { const r = await api.get("/admin/security-logs"); b.innerHTML = html`<div class="card">${table([{ h: "เวลา", f: (l) => dt(l.created_at) }, { h: "เหตุการณ์", f: (l) => html`<span class="badge ${/fail|lock|denied/i.test(l.event) ? "danger" : ""}">${l.event}</span>` }, { h: "ผู้ใช้", f: (l) => l.username }, { h: "IP", f: (l) => l.ip }], r.logs)}</div>`.s; }
  else if (ltab === "backup") await drawBackups();
  else b.innerHTML = html`<div class="card stack"><p class="muted">ส่งออกเป็น CSV (เปิดใน Excel ได้ ภาษาไทยไม่เพี้ยน)</p><div class="row gap wrap">${["orders", "users", "topups", "ledger"].map((w) => html`<button class="btn" data-act="export" data-what="${w}">${icon("download", 14)} ${{ orders: "ออเดอร์", users: "สมาชิก", topups: "เติมเงิน", ledger: "บัญชีเครดิต" }[w]}</button>`)}</div></div>`.s;
}

async function drawBackups() {
  const r = await api.get("/admin/backups"); const b = $("#lbody");
  b.innerHTML = html`<div class="card stack"><div class="row between wrap gap"><p class="muted">ระบบสำรองอัตโนมัติทุกวัน เก็บ 7 ชุดล่าสุด ไฟล์อยู่ในโฟลเดอร์ data/backups (บน Render ควรผูก Disk ไว้)</p><button class="btn primary" data-act="bk-now">${icon("db", 16)} สำรองตอนนี้</button></div>
    ${table([{ h: "ไฟล์", f: (x) => x.file }, { h: "เวลา", f: (x) => dt(x.at) }, { h: "ขนาด", cls: "num", f: (x) => (x.size / 1048576).toFixed(2) + " MB" }, { h: "", f: (x) => html`<button class="btn sm" data-act="bk-dl" data-f="${x.file}">${icon("download", 14)} ดาวน์โหลด</button>` }], r.backups, { empty: "ยังไม่มีไฟล์สำรอง" })}</div>`.s;
}
onMany({
  "bk-now": async () => { await api.post("/admin/backups", {}); toast("สำรองข้อมูลแล้ว", "success"); drawBackups(); },
  "bk-dl": async (el) => { const r = await fetch("/api/admin/backups/" + encodeURIComponent(el.dataset.f), { headers: { Authorization: "Bearer " + state.token } }); if (!r.ok) return fail(new Error("ดาวน์โหลดไม่สำเร็จ")); const u = URL.createObjectURL(await r.blob()); const a = Object.assign(document.createElement("a"), { href: u, download: el.dataset.f }); a.click(); setTimeout(() => URL.revokeObjectURL(u), 3000); },
});
onMany({
  "ct-tab": (el) => { ctab = el.dataset.k; drawContent(); },
  "ct-new": () => formModal("เพิ่ม" + CT[ctab].t, CT[ctab].form(), async (d, m) => { await api.post("/admin/" + ctab, d); m.close(); drawContent(); }),
  "ct-edit": (el) => { const r = items.find((x) => x.id === +el.dataset.id); formModal("แก้ไข", CT[ctab].form(r), async (d, m) => { await api.put(`/admin/${ctab}/${r.id}`, d); m.close(); drawContent(); }); },
  "ct-del": async (el) => { if (!(await confirmBox("ลบรายการนี้?", { danger: true }))) return; await api.del(`/admin/${ctab}/${el.dataset.id}`); drawContent(); },
  "ct-ai": async () => { const r = await api.post("/admin/ai/generate", { kind: "banner_copy", context: {} }); toast("ข้อความที่ AI คิดให้: " + r.text.replace(/\n/g, " / "), "info", 9000); },
  "up-to": async (el) => { const f = el.files[0]; if (!f) return; const r = await api.post("/admin/upload", { image: await readImage(f) }); el.closest("form").elements[el.dataset.target].value = r.url; toast("อัปโหลดแล้ว", "success"); },
  "g-new": () => formModal("เพิ่มรางวัล", gForm(), async (d, m) => { await api.post("/admin/gacha", d); m.close(); drawGacha(); }),
  "g-edit": (el) => { const r = items.find((x) => x.id === +el.dataset.id); formModal("แก้ไขรางวัล", gForm(r), async (d, m) => { await api.put("/admin/gacha/" + r.id, d); m.close(); drawGacha(); }); },
  "g-del": async (el) => { if (!(await confirmBox("ลบรางวัลนี้?", { danger: true }))) return; await api.del("/admin/gacha/" + el.dataset.id); drawGacha(); },
  "bc-send": async (f, d) => { if (!(await confirmBox(`ส่งประกาศ “${d.title}” ถึงสมาชิกทุกคน?`))) return; const r = await api.post("/admin/broadcast", d); toast(`ส่งถึง ${r.sent} คนแล้ว`, "success"); f.reset(); },
  "bc-ai": async () => { const r = await api.post("/admin/ai/generate", { kind: "announcement", context: {} }); $("#aview [name=body]").value = r.text; if (!$("#aview [name=title]").value) $("#aview [name=title]").value = "ประกาศจากร้าน"; },
  "s-tab": (el) => { const f = $("#sform"); if (f) { const c = collect(f); S = { ...S, site: mergeDeep(S.site, c.site), secrets: { ...S.secrets, ...Object.fromEntries(Object.entries(c.secrets)) } }; } stab = el.dataset.k; drawSettings(); },
  "s-save": async (f) => {
    const c = collect(f); const r = await api.put("/admin/settings", c); S = r; toast("บันทึกแล้ว", "success");
    state.boot.site = { ...state.boot.site, ...r.site }; document.documentElement.style.setProperty("--accent", r.site.accentColor); drawSettings();
  },
  "s-preset": (el) => { const f = $("#sform"); f.elements.primaryColor.value = el.dataset.p; f.elements.accentColor.value = el.dataset.a; document.documentElement.style.setProperty("--accent", el.dataset.a); toast("เลือกสีแล้ว — กดบันทึกเพื่อใช้งาน", "info"); },
  "bh-regen": async () => { const h = await api.post("/admin/bank-hook/regenerate", {}); drawHook(h); toast("สร้างคีย์ใหม่แล้ว — อย่าลืมแก้ในแอปส่งต่อ SMS", "success", 5000); },
  "s-notify": async () => { await api.put("/admin/settings", collect($("#sform"))); const r = await api.post("/admin/notify-test", {}); toast(r.ok ? "ส่งสำเร็จ ✓" : "ส่งไม่สำเร็จ: " + (r.last?.detail || "ยังไม่ได้ตั้งค่า"), r.ok ? "success" : "error", 6000); },
  "s-wlogs": async () => { const r = await api.get("/admin/webhook-logs"); (await import("../lib.js")).modal(html`${table([{ h: "เวลา", f: (l) => ago(l.created_at) }, { h: "ช่องทาง", f: (l) => l.target }, { h: "ผล", f: (l) => l.ok ? "✓" : "✗" }, { h: "รายละเอียด", f: (l) => l.detail }], r.logs)}`, { title: "ประวัติการแจ้งเตือน", size: "lg" }); },
  "l-tab": (el) => { ltab = el.dataset.k; drawLogs(); },
  backup: async () => { const r = await api("/admin/backup", { raw: true }); const b = await r.blob(); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `gamehub-${new Date().toISOString().slice(0, 10)}.db`; a.click(); },
});
function mergeDeep(a, b) { if (Array.isArray(b)) return b; if (b && typeof b === "object") { const o = { ...a }; for (const k in b) o[k] = mergeDeep(a?.[k], b[k]); return o; } return b; }
