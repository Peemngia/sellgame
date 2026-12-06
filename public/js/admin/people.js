import { api, state, html, icon, mount, $, $$, onMany, toast, confirmBox, promptBox, modal, copy, debounce, num, dt, ago, statusBadge, stars, download } from "../lib.js";
import { head, field, toggle, empty, table, formModal, money, tabs } from "./ui.js";
import { refreshCounts } from "./index.js";

let mode = "users", uq = "", usort = "new", users = [], tickets = [], tf = "open", reviews = [], curTicket = null;
export async function render(key, rest) {
  mode = key;
  if (key === "users") return loadUsers();
  if (key === "tickets") return rest[0] ? ticketDetail(rest[0]) : loadTickets();
  return loadReviews();
}

// ---------- users ----------
async function loadUsers() {
  const r = await api.get(`/admin/users?q=${encodeURIComponent(uq)}&sort=${usort}`); users = r.users;
  const keep = document.activeElement?.id === "uq";
  const isA = state.user.role === "admin";
  mount($("#aview"), html`${head("สมาชิก", `ทั้งหมด ${num(r.total)} คน`, html`<input id="uq" data-input="u-search" placeholder="ค้นหาชื่อ/อีเมล" value="${uq}" style="width:190px"><select data-change="u-sort" style="width:auto">${[["new", "ใหม่สุด"], ["spent", "ยอดซื้อสูงสุด"], ["balance", "เครดิตสูงสุด"], ["login", "ล็อกอินล่าสุด"]].map(([v, t]) => html`<option value="${v}" ${v === usort ? "selected" : ""}>${t}</option>`)}</select>${isA ? html`<button class="btn" data-act="export" data-what="users">${icon("download", 14)} CSV</button><button class="btn primary" data-act="u-new">${icon("plus", 16)} เพิ่ม</button>` : ""}`)}
    <div class="card">${table([
      { h: "ผู้ใช้", f: (u) => html`<a href="#" data-act="u-view" data-id="${u.id}"><b>${u.username}</b></a> ${u.role !== "member" ? html`<span class="badge accent">${u.role}</span>` : ""}${u.banned ? html` <span class="badge danger">ระงับ</span>` : ""}<div class="xs muted">${u.email || ""}</div>` },
      { h: "ระดับ", f: (u) => u.tier }, { h: "เครดิต", cls: "num", f: (u) => money(u.balance) }, { h: "แต้ม", cls: "num", f: (u) => num(u.points) }, { h: "ยอดซื้อรวม", cls: "num", f: (u) => money(u.totalSpent) },
      { h: "", f: (u) => html`<button class="btn sm" data-act="u-view" data-id="${u.id}">จัดการ</button>` }], users)}</div>`);
  if (keep) { const i = $("#uq"); i.focus(); i.setSelectionRange(99, 99); }
}
async function userModal(id) {
  const d = await api.get("/admin/users/" + id), u = d.user, isA = state.user.role === "admin";
  modal(html`<div class="stack"><div class="row between wrap"><div><h3>${u.username}</h3><div class="small muted">${u.email || "ไม่มีอีเมล"} · ระดับ ${u.tier} · แนะนำเพื่อน ${d.referrals} คน · 2FA ${u.totpEnabled ? "เปิด" : "ปิด"}</div></div><div class="right"><div class="xs muted">เครดิต</div><b style="font-size:1.4rem">${money(u.balance)}</b><div class="xs muted">${num(u.points)} แต้ม</div></div></div>
    ${isA ? html`<div class="row gap-s wrap"><button class="btn sm" data-act="u-bal" data-id="${u.id}">${icon("wallet", 14)} ปรับเครดิต</button><button class="btn sm" data-act="u-role" data-id="${u.id}" data-role="${u.role}">เปลี่ยนสิทธิ์</button><button class="btn sm" data-act="u-ban" data-id="${u.id}" data-ban="${u.banned ? 0 : 1}">${u.banned ? "ปลดระงับ" : "ระงับบัญชี"}</button><button class="btn sm" data-act="u-pw" data-id="${u.id}">รีเซ็ตรหัสผ่าน</button><button class="btn sm" data-act="u-out" data-id="${u.id}">บังคับออกจากระบบ</button>${u.totpEnabled ? html`<button class="btn sm" data-act="u-2fa" data-id="${u.id}">ปิด 2FA</button>` : ""}<button class="btn sm" data-act="u-strikes" data-id="${u.id}">ล้างบันทึกสลิปปลอม</button><button class="btn sm" data-act="u-note" data-id="${u.id}" data-note="${u.note || ""}">โน้ต</button></div>` : ""}
    ${u.note ? html`<div class="card" style="padding:8px"><small>📝 ${u.note}</small></div>` : ""}
    <details open><summary><b>ออเดอร์ล่าสุด</b></summary>${table([{ h: "รหัส", f: (o) => o.code }, { h: "ยอด", cls: "num", f: (o) => money(o.total) }, { h: "สถานะ", f: (o) => statusBadge(o.status) }, { h: "เวลา", f: (o) => ago(o.created_at) }], d.orders, { empty: "ยังไม่มีออเดอร์" })}</details>
    <details><summary><b>ประวัติเครดิต</b></summary>${table([{ h: "ประเภท", f: (l) => l.type }, { h: "จำนวน", cls: "num", f: (l) => html`<span style="color:var(--${l.amount >= 0 ? "success" : "danger"})">${l.amount > 0 ? "+" : ""}${l.amount}</span>` }, { h: "คงเหลือ", cls: "num", f: (l) => l.balance_after }, { h: "หมายเหตุ", f: (l) => l.note || l.ref || "" }, { h: "เวลา", f: (l) => ago(l.created_at) }], d.ledger)}</details>
    <details><summary><b>ล็อกอิน/ความปลอดภัย</b></summary>${table([{ h: "เหตุการณ์", f: (l) => l.event }, { h: "IP", f: (l) => l.ip }, { h: "เวลา", f: (l) => dt(l.created_at) }], d.logins)}</details></div>`, { title: "ข้อมูลสมาชิก", size: "lg" });
}
const closeAll = () => $$(".modal-wrap").forEach((w) => w.remove());
const reopen = (id) => { closeAll(); userModal(id); loadUsers(); };

// ---------- tickets ----------
async function loadTickets() {
  tickets = (await api.get("/admin/tickets" + (tf ? "?status=" + tf : ""))).tickets;
  mount($("#aview"), html`${head("ตั๋วแจ้งปัญหา")}${tabs([["open", "รอตอบ"], ["answered", "ตอบแล้ว"], ["closed", "ปิดแล้ว"], ["", "ทั้งหมด"]], tf, "tk-tab")}
    <div class="card">${table([{ h: "ตั๋ว", f: (t) => html`<a href="/admin/tickets/${t.code}"><b>${t.subject}</b></a><div class="xs muted">${t.code} · ${t.category}${t.order_code ? " · " + t.order_code : ""}</div>` }, { h: "ลูกค้า", f: (t) => t.username }, { h: "สถานะ", f: (t) => html`<span class="badge ${t.status === "open" ? "danger" : t.status === "answered" ? "info" : ""}">${{ open: "รอตอบ", answered: "ตอบแล้ว", closed: "ปิด" }[t.status]}</span>` }, { h: "อัปเดต", f: (t) => ago(t.updated_at) }], tickets, { empty: "ไม่มีตั๋ว" })}</div>`);
}
async function ticketDetail(code) {
  const d = await api.get("/admin/tickets/" + code); curTicket = d;
  const t = d.ticket;
  mount($("#aview"), html`${head(t.subject, `${t.code} · ${t.username} · ${t.category}`, html`<a class="btn" href="/admin/tickets">← กลับ</a>${t.status !== "closed" ? html`<button class="btn" data-act="tk-close" data-code="${t.code}">ปิดตั๋ว</button>` : html`<button class="btn" data-act="tk-open" data-code="${t.code}">เปิดใหม่</button>`}`)}
    <div class="grid" style="grid-template-columns:2fr 1fr"><div class="card stack">${d.messages.map((m) => html`<div class="bubble ${m.sender === "staff" ? "me" : ""}" style="max-width:90%">${m.body}<div class="xs" style="opacity:.7;margin-top:4px">${m.sender === "staff" ? "ทีมงาน" : t.username} · ${ago(m.created_at)}</div></div>`)}
      <form class="stack-s" data-submit="tk-reply"><input type="hidden" name="code" value="${t.code}"><textarea name="message" rows="3" placeholder="พิมพ์ข้อความตอบลูกค้า" required></textarea><div class="row gap-s wrap"><button class="btn primary">${icon("send", 14)} ส่ง</button><button type="button" class="btn" data-act="tk-ai">${icon("robot", 14)} ให้ AI ร่างคำตอบ</button><label class="small row gap-s"><input type="checkbox" name="close"> ปิดตั๋วหลังตอบ</label></div></form></div>
    <div class="card stack-s"><b>คำสั่งซื้อที่เกี่ยวข้อง</b>${d.order ? html`<div class="small">${d.order.code} · ${money(d.order.total)} ${statusBadge(d.order.status)}</div>${d.items.map((i) => html`<div class="row between small"><span>${i.product_name}</span>${i.refunded ? html`<span class="badge danger">คืนแล้ว</span>` : html`<button class="btn sm" data-act="tk-replace" data-id="${i.id}" data-code="${t.code}">เปลี่ยนรหัส</button>`}</div>`)}` : html`<p class="muted small">ไม่ได้ระบุออเดอร์</p>`}</div></div>`);
}

// ---------- reviews ----------
async function loadReviews() {
  reviews = (await api.get("/admin/reviews")).reviews;
  mount($("#aview"), html`${head("รีวิวจากลูกค้า", `${reviews.length} รายการ`)}<div class="card">${table([
    { h: "สินค้า / ผู้รีวิว", f: (r) => html`<b>${r.product}</b><div class="xs muted">${r.username} · ${ago(r.created_at)}</div>` }, { h: "คะแนน", f: (r) => stars(r.rating) },
    { h: "ข้อความ", f: (r) => html`<span class="small">${r.comment || "-"}</span>${r.reply ? html`<div class="xs muted">↳ ร้านตอบ: ${r.reply}</div>` : ""}` },
    { h: "", f: (r) => html`<div class="row gap-s wrap"><button class="btn sm" data-act="rv-reply" data-id="${r.id}">ตอบ</button><button class="btn sm" data-act="rv-hide" data-id="${r.id}" data-h="${r.hidden ? 0 : 1}">${r.hidden ? "แสดง" : "ซ่อน"}</button>${state.user.role === "admin" ? html`<button class="btn sm danger" data-act="rv-del" data-id="${r.id}">${icon("trash", 12)}</button>` : ""}</div>` }], reviews, { empty: "ยังไม่มีรีวิว" })}</div>`);
}

onMany({
  "u-search": debounce((el) => { uq = el.value; loadUsers(); }, 350), "u-sort": (el) => { usort = el.value; loadUsers(); },
  "u-view": (el) => userModal(+el.dataset.id),
  "u-new": () => formModal("เพิ่มสมาชิก", html`${field("ชื่อผู้ใช้", "username", "", { required: true })}${field("อีเมล", "email", "", { type: "email" })}${field("รหัสผ่าน (8+ ตัว)", "password", "", { type: "password", required: true })}${field("สิทธิ์", "role", "member", { type: "select", options: [["member", "สมาชิก"], ["staff", "พนักงาน"], ["admin", "แอดมิน"]] })}`, async (d, m) => { await api.post("/admin/users", d); m.close(); toast("เพิ่มแล้ว", "success"); loadUsers(); }),
  "u-bal": async (el) => {
    const amt = await promptBox("จำนวนเงิน (ใส่ลบเพื่อหักเครดิต)", { title: "ปรับเครดิต", type: "number" }); if (amt === null || amt === "") return;
    const note = await promptBox("เหตุผล", { value: "แอดมินปรับยอด" }); if (note === null) return;
    const r = await api.post(`/admin/users/${el.dataset.id}/balance`, { amount: Number(amt), note }); toast("ยอดใหม่ " + money(r.balance), "success"); reopen(el.dataset.id);
  },
  "u-role": async (el) => { const r = await promptBox("สิทธิ์ใหม่ (member / staff / admin)", { value: el.dataset.role }); if (!r) return; await api.put("/admin/users/" + el.dataset.id, { role: r.trim() }); toast("อัปเดตแล้ว", "success"); reopen(el.dataset.id); },
  "u-ban": async (el) => { const ban = el.dataset.ban === "1"; if (!(await confirmBox(ban ? "ระงับบัญชีนี้? (จะถูกบังคับออกจากระบบ)" : "ปลดระงับบัญชี?", { danger: ban }))) return; await api.put("/admin/users/" + el.dataset.id, { banned: ban }); reopen(el.dataset.id); },
  "u-pw": async (el) => { if (!(await confirmBox("รีเซ็ตรหัสผ่านเป็นรหัสชั่วคราว?"))) return; const r = await api.post(`/admin/users/${el.dataset.id}/reset-password`, {}); modal(html`<p>รหัสผ่านชั่วคราว (แจ้งลูกค้า — ระบบจะบังคับเปลี่ยนเมื่อเข้าสู่ระบบ)</p><code style="font-size:1.3rem">${r.password}</code><div class="mt"><button class="btn" data-act="copy" data-text="${r.password}">คัดลอก</button></div>`, { title: "รีเซ็ตแล้ว", size: "sm" }); },
  "u-out": async (el) => { await api.post(`/admin/users/${el.dataset.id}/logout`, {}); toast("บังคับออกจากระบบแล้ว", "success"); },
  "u-2fa": async (el) => { if (!(await confirmBox("ปิด 2FA ของผู้ใช้นี้?", { danger: true }))) return; await api.post(`/admin/users/${el.dataset.id}/disable-2fa`, {}); reopen(el.dataset.id); },
  "u-strikes": async (el) => { if (!(await confirmBox("ล้างบันทึกสลิปปลอมของผู้ใช้นี้ (ปลดบล็อกเติมด้วยสลิป)?"))) return; await api.post(`/admin/users/${el.dataset.id}/clear-strikes`, {}); toast("ล้างแล้ว", "success"); },
  "u-note": async (el) => { const n = await promptBox("โน้ตภายใน", { value: el.dataset.note, textarea: true }); if (n === null) return; await api.put("/admin/users/" + el.dataset.id, { note: n }); reopen(el.dataset.id); },
  "tk-tab": (el) => { tf = el.dataset.k; loadTickets(); },
  "tk-reply": async (f, d) => { await api.post(`/admin/tickets/${d.code}/reply`, { message: d.message, close: f.close.checked }); toast("ส่งแล้ว", "success"); ticketDetail(d.code); refreshCounts(); },
  "tk-close": async (el) => { await api.post(`/admin/tickets/${el.dataset.code}/status`, { status: "closed" }); ticketDetail(el.dataset.code); refreshCounts(); },
  "tk-open": async (el) => { await api.post(`/admin/tickets/${el.dataset.code}/status`, { status: "open" }); ticketDetail(el.dataset.code); refreshCounts(); },
  "tk-replace": async (el) => { if (!(await confirmBox("ตัดสต็อกใหม่ส่งให้ลูกค้าแทนรหัสเดิม?"))) return; await api.post(`/admin/order-items/${el.dataset.id}/replace`, {}); toast("เปลี่ยนรหัสแล้ว", "success"); ticketDetail(el.dataset.code); },
  "tk-ai": async (el) => {
    const last = [...curTicket.messages].reverse().find((m) => m.sender !== "staff"); el.disabled = true;
    try { const r = await api.post("/admin/ai/generate", { kind: "ticket_reply", context: { subject: curTicket.ticket.subject, message: last?.body || "" } }); $("textarea[name=message]").value = r.text; toast("AI ร่างให้แล้ว — ตรวจแก้ก่อนส่ง", "success"); } finally { el.disabled = false; }
  },
  "rv-reply": async (el) => { const r = reviews.find((x) => x.id === +el.dataset.id); const t = await promptBox("ข้อความตอบรีวิว", { value: r.reply, textarea: true }); if (t === null) return; await api.put("/admin/reviews/" + r.id, { reply: t }); loadReviews(); },
  "rv-hide": async (el) => { await api.put("/admin/reviews/" + el.dataset.id, { hidden: el.dataset.h === "1" }); loadReviews(); },
  "rv-del": async (el) => { if (!(await confirmBox("ลบรีวิวนี้?", { danger: true }))) return; await api.del("/admin/reviews/" + el.dataset.id); loadReviews(); },
});
