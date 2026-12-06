import { api, state, html, icon, mount, $, $$, onMany, toast, fail, confirmBox, promptBox, modal, copy, debounce, num, dt, ago, statusBadge, toLocalInput, download, esc } from "../lib.js";
import { head, field, toggle, empty, table, formModal, money, tabs } from "./ui.js";
import { refreshCounts } from "./index.js";

let mode = "orders", ordF = { q: "", status: "" }, tpF = "pending", orders = [], topups = [], coupons = [];
export async function render(key) { mode = key; await ({ orders: loadOrders, topups: loadTopups, coupons: loadCoupons })[key](); }

// ---------- orders ----------
async function loadOrders() {
  const qs = new URLSearchParams({ q: ordF.q, status: ordF.status, limit: 100 });
  const r = await api.get("/admin/orders?" + qs); orders = r.orders;
  const keep = document.activeElement?.id === "oq";
  mount($("#aview"), html`${head("ออเดอร์", `ทั้งหมด ${num(r.total)} รายการ`, html`<input id="oq" data-input="o-search" placeholder="รหัสออเดอร์ / ผู้ใช้" value="${ordF.q}" style="width:200px"><select data-change="o-status" style="width:auto">${[["", "ทุกสถานะ"], ["completed", "สำเร็จ"], ["partial_refund", "คืนบางส่วน"], ["refunded", "คืนเงินแล้ว"]].map(([v, t]) => html`<option value="${v}" ${v === ordF.status ? "selected" : ""}>${t}</option>`)}</select><button class="btn" data-act="export" data-what="orders">${icon("download", 14)} CSV</button>`)}
    <div class="card">${table([
      { h: "รหัส", f: (o) => html`<a href="#" data-act="o-view" data-id="${o.id}"><b>${o.code}</b></a><div class="xs muted">${dt(o.createdAt)}</div>` },
      { h: "ลูกค้า", f: (o) => o.username }, { h: "สินค้า", f: (o) => html`<span class="small">${o.names}</span>` },
      { h: "ยอด", cls: "num", f: (o) => money(o.total) }, { h: "สถานะ", f: (o) => statusBadge(o.status) },
      { h: "", f: (o) => html`<button class="btn sm" data-act="o-view" data-id="${o.id}">ดู</button>` }], orders, { empty: "ไม่พบออเดอร์" })}</div>`);
  if (keep) { const i = $("#oq"); i.focus(); i.setSelectionRange(99, 99); }
}
async function orderModal(id) {
  const { order: o, items } = await api.get("/admin/orders/" + id);
  const admin = state.user.role === "admin";
  const m = modal(html`<div class="stack"><div class="row between wrap"><div><b>${o.code}</b> · ${o.username}<div class="xs muted">${dt(o.created_at)}${o.coupon_code ? " · คูปอง " + o.coupon_code : ""}</div></div>${statusBadge(o.status)}</div>
    <div class="small">ยอดชำระ <b>${money(o.total)}</b>${o.refunded ? html` · คืนแล้ว <b>${money(o.refunded)}</b>` : ""}${o.discount ? html` · ส่วนลด ${money(o.discount)}` : ""}</div>
    ${items.map((i) => html`<div class="card" style="padding:10px"><div class="row between"><b>${i.name}</b><span>${money(i.price)} ${i.refunded ? html`<span class="badge danger">คืนแล้ว</span>` : ""}${i.replaced ? html`<span class="badge info">เปลี่ยนให้</span>` : ""}</span></div>
      ${i.secret ? html`<code style="word-break:break-all;display:block;margin:6px 0">${i.secret}</code>` : ""}
      <div class="row gap-s">${i.secret ? html`<button class="btn sm" data-act="copy" data-text="${i.secret}">คัดลอก</button>` : ""}${!i.refunded ? html`<button class="btn sm" data-act="i-replace" data-id="${i.id}" data-oid="${o.id}">เปลี่ยนรหัสใหม่</button>` : ""}${admin && !i.refunded ? html`<button class="btn sm danger" data-act="i-refund" data-id="${i.id}" data-oid="${o.id}">คืนเงินรายการนี้</button>` : ""}</div></div>`)}
    ${admin && o.status !== "refunded" ? html`<button class="btn danger" data-act="o-refund" data-oid="${o.id}">คืนเงินทั้งออเดอร์</button>` : ""}</div>`, { title: "รายละเอียดออเดอร์", size: "lg" });
}
async function refund(oid, itemIds, label) {
  const reason = await promptBox(`เหตุผลการคืนเงิน (${label})`, { title: "คืนเงินเข้ากระเป๋าลูกค้า", okText: "คืนเงิน" });
  if (reason === null) return;
  const r = await api.post(`/admin/orders/${oid}/refund`, { itemIds, reason });
  toast(`คืนเงิน ${money(r.amount)} แล้ว`, "success");
  $$(".modal-wrap").forEach((w) => w.querySelector("[data-close]")?.click()); loadOrders();
}

// ---------- topups ----------
async function loadBank() {
  const ev = (await api.get("/admin/bank-events")).events;
  mount($("#aview"), html`${head("เติมเงิน", "ข้อความเงินเข้าที่โทรศัพท์ส่งมา (เติมอัตโนมัติ)")}${tabs([["pending", "รอตรวจ"], ["approved", "อนุมัติแล้ว"], ["rejected", "ปฏิเสธ"], ["", "ทั้งหมด"], ["bank", "รายการจากธนาคาร"]], tpF, "t-tab")}
    <div class="card">${table([{ h: "เวลา", f: (e) => dt(e.created_at) }, { h: "ข้อความ", f: (e) => html`<span class="small">${e.text}</span>` }, { h: "ยอด", cls: "num", f: (e) => e.amount ? money(e.amount) : "-" },
      { h: "ผล", f: (e) => html`<span class="badge ${{ matched: "success", unmatched: "danger", duplicate: "warn", ignored: "" }[e.status]}">${{ matched: "เติมให้แล้ว", unmatched: "จับคู่ไม่ได้", duplicate: "ซ้ำ", ignored: "ข้าม" }[e.status]}</span><div class="xs muted">${e.topup_code || e.note || ""}</div>` }], ev, { empty: "ยังไม่มีข้อความจากธนาคาร" })}</div>`);
}
async function loadTopups() {
  if (tpF === "bank") return loadBank();
  topups = (await api.get("/admin/topups?status=" + tpF)).topups;
  const pend = tpF === "pending";
  mount($("#aview"), html`${head("เติมเงิน", "ตรวจสลิปและอนุมัติยอด", html`${state.user.role === "admin" && pend && topups.length ? html`<button class="btn" data-act="t-bulk">${icon("bolt", 14)} อนุมัติรายการเสี่ยงต่ำทั้งหมด</button>` : ""}<button class="btn" data-act="export" data-what="topups">${icon("download", 14)} CSV</button>`)}
    ${tabs([["pending", "รอตรวจ"], ["approved", "อนุมัติแล้ว"], ["rejected", "ปฏิเสธ"], ["", "ทั้งหมด"], ["bank", "รายการจากธนาคาร"]], tpF, "t-tab")}
    <div class="card">${table([
      { h: "รายการ", f: (t) => html`<b>${t.code}</b><div class="xs muted">${dt(t.createdAt)}</div>` }, { h: "ลูกค้า", f: (t) => t.username },
      { h: "ช่องทาง", f: (t) => html`<span class="badge">${t.channel}</span>` }, { h: "จำนวน", cls: "num", f: (t) => money(t.amount) },
      { h: "ความเสี่ยง", f: (t) => html`<span class="badge ${t.risk >= 60 ? "danger" : t.risk >= 30 ? "warn" : "success"}" title="${t.riskNotes || ""}">${t.risk ?? 0}</span>${t.riskNotes ? html`<div class="xs muted">${t.riskNotes}</div>` : ""}` },
      { h: "สถานะ", f: (t) => html`${statusBadge(t.status)}${t.verifiedBy ? html`<div class="xs muted">${t.verifiedBy}</div>` : ""}${t.note ? html`<div class="xs muted">${t.note}</div>` : ""}` },
      { h: "", f: (t) => html`<div class="row gap-s wrap">${t.slip ? html`<button class="btn sm" data-act="t-slip" data-f="${t.slip}">${icon("image", 14)} สลิป</button>` : ""}${t.status === "pending" ? html`<button class="btn sm primary" data-act="t-ok" data-id="${t.id}">อนุมัติ</button><button class="btn sm danger" data-act="t-no" data-id="${t.id}">ปฏิเสธ</button>` : ""}</div>` }], topups, { empty: "ไม่มีรายการ" })}</div>`);
}

// ---------- coupons ----------
async function loadCoupons() {
  coupons = (await api.get("/admin/coupons")).coupons;
  mount($("#aview"), html`${head("คูปองและโค้ดของขวัญ", "โค้ดส่วนลดตอนซื้อ และโค้ดแจกเครดิต (topup_gift)", html`<button class="btn primary" data-act="cp-new">${icon("plus", 16)} สร้างโค้ด</button>`)}
    <div class="card">${table([
      { h: "โค้ด", f: (c) => html`<code>${c.code}</code> <button class="btn sm" data-act="copy" data-text="${c.code}">${icon("copy", 12)}</button><div class="xs muted">${c.note || ""}</div>` },
      { h: "ชนิด", f: (c) => ({ percent: "ลด %", fixed: "ลดบาท", topup_gift: "แจกเครดิต" })[c.type] },
      { h: "มูลค่า", cls: "num", f: (c) => c.type === "percent" ? c.value + "%" : money(c.value) },
      { h: "ขั้นต่ำ", cls: "num", f: (c) => c.min_spend ? money(c.min_spend) : "-" },
      { h: "ใช้แล้ว", cls: "num", f: (c) => `${c.used || 0}/${c.max_uses}` },
      { h: "หมดอายุ", f: (c) => c.expires_at ? dt(c.expires_at) : "ไม่มี" },
      { h: "เปิด", f: (c) => html`<span class="pill-switch"><input type="checkbox" ${c.active ? "checked" : ""} data-change="cp-toggle" data-id="${c.id}"><span></span></span>` },
      { h: "", f: (c) => html`<button class="btn sm danger" data-act="cp-del" data-id="${c.id}">${icon("trash", 14)}</button>` }], coupons, { empty: "ยังไม่มีคูปอง" })}</div>`);
}

onMany({
  "o-search": debounce((el) => { ordF.q = el.value; loadOrders(); }, 350),
  "o-status": (el) => { ordF.status = el.value; loadOrders(); },
  "o-view": (el) => orderModal(+el.dataset.id),
  "i-replace": async (el) => { if (!(await confirmBox("ตัดสต็อกใหม่ส่งให้ลูกค้าแทนรหัสเดิม?"))) return; const r = await api.post(`/admin/order-items/${el.dataset.id}/replace`, {}); toast("เปลี่ยนรหัสแล้ว", "success"); $$(".modal-wrap").forEach((w) => w.remove()); orderModal(+el.dataset.oid); },
  "i-refund": (el) => refund(+el.dataset.oid, [+el.dataset.id], "รายการเดียว"),
  "o-refund": (el) => refund(+el.dataset.oid, [], "ทั้งออเดอร์"),
  "t-tab": (el) => { tpF = el.dataset.k; loadTopups(); },
  "t-ok": async (el) => { const t = topups.find((x) => x.id === +el.dataset.id); if (!(await confirmBox(`อนุมัติเติมเงิน ${money(t.amount)} ให้ ${t.username}?`))) return; await api.post(`/admin/topups/${t.id}/approve`, {}); toast("อนุมัติแล้ว", "success"); loadTopups(); refreshCounts(); },
  "t-no": async (el) => { const reason = await promptBox("เหตุผลที่ปฏิเสธ", { okText: "ปฏิเสธ" }); if (reason === null) return; const fake = await confirmBox("สลิปนี้เป็นสลิปปลอม/ทุจริตใช่ไหม? ครบ 2 ครั้งใน 90 วัน ระบบจะบล็อกการเติมด้วยสลิปของคนนี้\n\n(กด “ยกเลิก” = ปฏิเสธธรรมดา ไม่นับเป็นสลิปปลอม)", { okText: "ใช่ สลิปปลอม", danger: true }); await api.post(`/admin/topups/${el.dataset.id}/reject`, { reason, fake }); toast(fake ? "ปฏิเสธและบันทึกว่าเป็นสลิปปลอม" : "ปฏิเสธแล้ว"); loadTopups(); refreshCounts(); },
  "t-bulk": async () => { if (!(await confirmBox("อนุมัติทุกรายการที่คะแนนความเสี่ยง ≤ 30 (ไม่รวม TrueMoney)?"))) return; const r = await api.post("/admin/topups/bulk-approve", { maxRisk: 30 }); toast(`อนุมัติ ${r.approved} รายการ`, "success"); loadTopups(); refreshCounts(); },
  "t-slip": async (el) => {
    const r = await api("/admin/slip/" + encodeURIComponent(el.dataset.f), { raw: true }); const url = URL.createObjectURL(await r.blob());
    modal(html`<img src="${url}" alt="สลิป" style="max-width:100%;border-radius:12px">`, { title: "สลิปโอนเงิน", size: "sm" });
  },
  "cp-new": () => formModal("สร้างคูปอง / โค้ดของขวัญ", html`<div class="grid g2">${field("ชนิด", "type", "percent", { type: "select", options: [["percent", "ลดเป็น %"], ["fixed", "ลดเป็นบาท"], ["topup_gift", "โค้ดแจกเครดิต"]] })}${field("มูลค่า", "value", "", { type: "number", required: true, step: "0.01", min: 0 })}
    ${field("โค้ด (เว้นว่าง = สุ่ม)", "code", "")}${field("สร้างกี่โค้ด", "bulk", 1, { type: "number", min: 1, max: 200 })}${field("ยอดซื้อขั้นต่ำ", "minSpend", 0, { type: "number", min: 0 })}${field("ลดสูงสุด (฿)", "maxDiscount", "", { type: "number", min: 0 })}
    ${field("ใช้ได้รวมกี่ครั้ง", "maxUses", 100, { type: "number", min: 1 })}${field("ต่อคนกี่ครั้ง", "perUser", 1, { type: "number", min: 1 })}${field("หมดอายุ", "expiresAt", "", { type: "datetime-local" })}${field("โน้ต", "note", "")}</div>`,
    async (d, m) => { const r = await api.post("/admin/coupons", { ...d, maxDiscount: d.maxDiscount || 0 }); m.close(); toast("สร้างแล้ว", "success"); if (r.codes.length > 1) { modal(html`<textarea rows="10" readonly style="width:100%">${r.codes.join("\n")}</textarea><button class="btn mt" data-act="copy" data-text="${r.codes.join("\n")}">คัดลอกทั้งหมด</button>`, { title: `โค้ดที่สร้าง ${r.codes.length} อัน`, size: "sm" }); } loadCoupons(); }),
  "cp-toggle": async (el) => { await api.put("/admin/coupons/" + el.dataset.id, { active: el.checked }); toast("อัปเดตแล้ว"); },
  "cp-del": async (el) => { if (!(await confirmBox("ลบโค้ดนี้?", { danger: true }))) return; await api.del("/admin/coupons/" + el.dataset.id); loadCoupons(); },
  export: async (el) => { const r = await api("/admin/export/" + el.dataset.what, { raw: true }); download(`${el.dataset.what}-${new Date().toISOString().slice(0, 10)}.csv`, "﻿" + (await r.text()), "text/csv"); },
});
