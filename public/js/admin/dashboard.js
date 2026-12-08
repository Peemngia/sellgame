import { api, state, html, icon, mount, $, on, onMany, toast, dt, ago, num, store } from "../lib.js";
import { navigate } from "../router.js";
import { head, money, empty } from "./ui.js";
import { chartSvg, legend, hbars } from "./charts.js";

let days = 30, data = null;
export async function render() {
  data = await api.get("/admin/dashboard?days=" + days);
  draw();
  if (state.user.role === "admin") { loadSetup(); loadInsights(); }
}
function delta(cur, prev) { if (!prev) return ""; const p = Math.round(((cur - prev) / prev) * 100); return html`<span class="delta ${p >= 0 ? "up" : "down"}">${icon(p >= 0 ? "trend" : "trenddown", 14)} ${p >= 0 ? "+" : ""}${p}% จากช่วงก่อน</span>`; }
function draw() {
  const d = data, k = d.kpi;
  const labels = d.daily.map((x) => x.d.slice(5)), series = [{ name: "ยอดขาย", color: "var(--accent)", values: d.daily.map((x) => x.revenue), type: "bar" }, { name: "เติมเงินเข้า", color: "var(--success)", values: d.daily.map((x) => x.topup), type: "line" }];
  mount($("#aview"), html`${head("ภาพรวมร้านค้า", `ข้อมูลย้อนหลัง ${days} วัน`, html`<select data-change="dash-days" style="width:auto">${[[7, "7 วัน"], [14, "14 วัน"], [30, "30 วัน"], [90, "90 วัน"]].map(([v, t]) => html`<option value="${v}" ${v === days ? "selected" : ""}>${t}</option>`)}</select><button class="btn" data-act="dash-refresh">${icon("refresh", 16)}</button>`)}
    ${(d.pending.topups || d.pending.tickets) ? html`<div class="card accent mb row gap wrap">${icon("bell", 20)}<b>รอดำเนินการ:</b>
      ${d.pending.topups ? html`<a class="badge warn" href="/admin/topups">เติมเงินรอตรวจ ${d.pending.topups}</a>` : ""}${d.pending.tickets ? html`<a class="badge danger" href="/admin/tickets">ตั๋วรอตอบ ${d.pending.tickets}</a>` : ""}${d.pending.reviews ? html`<a class="badge info" href="/admin/reviews">รีวิวยังไม่ตอบ ${d.pending.reviews}</a>` : ""}</div>` : ""}
    <div id="setup"></div>
    <div class="grid g4 g-keep2 mb">
      <div class="card kpi"><span class="lbl">${icon("cash", 15)} ยอดขายสุทธิ</span><span class="val">${money(k.revenue)}</span>${delta(k.revenue, k.revenuePrev)}</div>
      <div class="card kpi"><span class="lbl">${icon("trend", 15)} กำไรขั้นต้น</span><span class="val">${money(k.profit)}</span><span class="muted xs">${k.revenue ? Math.round((k.profit / k.revenue) * 100) : 0}% ของยอดขาย</span></div>
      <div class="card kpi"><span class="lbl">${icon("receipt", 15)} ออเดอร์</span><span class="val">${num(k.orders)}</span><span class="muted xs">เฉลี่ย ${money(k.avgOrder)}/ออเดอร์</span></div>
      <div class="card kpi"><span class="lbl">${icon("wallet", 15)} เติมเงินเข้า</span><span class="val">${money(k.topups)}</span><span class="muted xs">สมาชิกใหม่ ${k.newUsers} คน</span></div></div>
    <div class="grid" style="grid-template-columns:2fr 1fr" id="dash-main">
      <div class="card"><div class="row between wrap mb"><b>ยอดขายรายวัน</b>${legend(series)}</div>${chartSvg(labels, series)}</div>
      <div class="card"><b>สินค้าขายดี</b>${d.topProducts.length ? hbars(d.topProducts.map((p) => ({ label: p.name, value: p.qty })), { fmtv: (v) => v + " ชิ้น" }) : empty("ยังไม่มียอดขาย", "chart")}</div></div>
    <div class="grid g3 mt">
      <div class="card"><b>ลูกค้าดีเด่น</b>${d.topCustomers.length ? d.topCustomers.map((c, i) => html`<div class="row between mt-s small"><span>${["🥇", "🥈", "🥉", "4.", "5."][i]} ${c.username}</span><b>${money(c.spent)}</b></div>`) : empty("ยังไม่มีข้อมูล", "users")}</div>
      <div class="card"><b>${icon("alert", 16)} สต็อกใกล้หมด</b>${d.lowStock.length ? d.lowStock.map((p) => html`<div class="row between mt-s small"><a href="/admin/products" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:75%">${p.name}</a><span class="badge ${p.stock ? "warn" : "danger"}">${p.stock ? "เหลือ " + p.stock : "หมด"}</span></div>`) : html`<p class="muted small mt-s">สต็อกปกติทุกรายการ ✓</p>`}</div>
      <div class="card"><b>สถานะการเงิน</b><div class="row between mt-s small"><span class="muted">เครดิตค้างในระบบ</span><b>${money(k.liabilities)}</b></div><div class="row between mt-s small"><span class="muted">มูลค่าสต็อก (ราคาขาย)</span><b>${money(k.stockValue)}</b></div><div class="row between mt-s small"><span class="muted">สมาชิกทั้งหมด</span><b>${num(k.members)}</b></div>
        ${d.channels.map((c) => html`<div class="row between mt-s small"><span class="muted">เติมผ่าน ${c.channel}</span><span>${money(c.amount)} (${c.n})</span></div>`)}</div></div>
    ${state.user.role === "admin" ? html`<div class="card mt" id="insights"><div class="row between mb"><b>${icon("brain", 18)} AI Insights — สิ่งที่ควรทำวันนี้</b><button class="btn sm" data-act="ins-reload">${icon("refresh", 14)} วิเคราะห์ใหม่</button></div><div class="loading" style="padding:20px"><span class="spinner"></span></div></div>` : ""}
    <div class="card mt"><b>กิจกรรมล่าสุดของทีมงาน</b>${d.recent.map((r) => html`<div class="row gap small mt-s"><span class="badge">${r.via}</span><span><b>${r.actor_name}</b> ${r.action} <span class="muted">${r.target}</span></span><span class="muted xs" style="margin-left:auto">${ago(r.created_at)}</span></div>`)}</div>`);
  if (innerWidth < 900) $("#dash-main").style.gridTemplateColumns = "1fr";
}
async function loadSetup() {
  const box = $("#setup"); if (!box) return;
  try {
    const r = await api.get("/admin/setup-status"); if (r.done === r.total || store.get("gh_setup_hide") === "1") return;
    const pct = Math.round((r.done / r.total) * 100);
    mount(box, html`<div class="card mb stack-s"><div class="row between wrap gap"><div><b>${icon("flag", 16)} เริ่มต้นตั้งค่าร้าน — ${r.done}/${r.total} ขั้นตอน</b><div class="muted xs">ทำตามลำดับเพื่อให้ร้านพร้อมขายจริง</div></div><button class="btn sm" data-act="setup-hide">ซ่อน</button></div>
      <div class="progress"><b style="width:${pct}%"></b></div>
      <div class="grid g2">${r.items.map((i) => html`<a class="setup-item ${i.done ? "done" : ""}" href="${i.link}">${icon(i.done ? "check" : "right", 16)}<span><b>${i.title}</b><small class="muted">${i.hint}</small></span></a>`)}</div></div>`);
  } catch {}
}
on("setup-hide", () => { store.set("gh_setup_hide", "1"); mount($("#setup"), ""); });
async function loadInsights() {
  const box = $("#insights"); if (!box) return;
  try {
    const r = await api.get("/admin/ai/insights");
    if (!$("#insights")) return;
    $("#insights").querySelector(".loading")?.remove();
    const wrap = document.createElement("div"); wrap.className = "stack";
    wrap.innerHTML = r.items.map((i, n) => html`<div class="insight ${i.level}"><span class="lv"></span><div class="grow"><b>${i.title}</b><div class="small muted">${i.detail}</div></div>${i.prompt ? html`<button class="btn sm soft" data-act="ins-do" data-n="${n}">${icon("robot", 14)} ถาม/สั่ง AI</button>` : ""}</div>`).map((x) => x.s).join("");
    $("#insights").appendChild(wrap);
    $("#insights").insertAdjacentHTML("beforeend", `<p class="hint mt-s">วิเคราะห์โดย: ${r.engine === "llm" ? "AI (LLM)" : "กฎวิเคราะห์ในระบบ"}${r.note ? " — " + r.note.replace(/</g, "&lt;") : ""}</p>`);
    window.__insights = r.items;
  } catch (e) { const l = $("#insights")?.querySelector(".loading"); if (l) l.outerHTML = `<p class="muted small">โหลด Insight ไม่สำเร็จ: ${e.message}</p>`; }
}
onMany({
  "dash-days": (el) => { days = Number(el.value); render(); },
  "dash-refresh": () => render(),
  "ins-reload": () => { const b = $("#insights"); b.querySelectorAll(".stack,p.hint").forEach((x) => x.remove()); b.insertAdjacentHTML("beforeend", `<div class="loading" style="padding:20px"><span class="spinner"></span></div>`); loadInsights(); },
  "ins-do": (el) => { store.set("gh_ai_prompt", window.__insights[Number(el.dataset.n)].prompt); navigate("/admin/ai"); },
});
