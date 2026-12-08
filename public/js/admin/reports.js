import { api, html, icon, mount, $, onMany, num } from "../lib.js";
import { head, money, empty } from "./ui.js";
import { chartSvg, hbars } from "./charts.js";

let days = 30;
const WD = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
export async function render() {
  const r = await api.get("/admin/reports?days=" + days), t = r.totals;
  const hourSeries = [{ name: "ออเดอร์", color: "var(--accent)", values: r.hours, type: "bar" }];
  const wdSeries = [{ name: "ออเดอร์", color: "var(--accent)", values: r.weekdays, type: "bar" }];
  const peak = r.hours.indexOf(Math.max(...r.hours));
  mount($("#aview"), html`${head("รายงานและวิเคราะห์", `ย้อนหลัง ${days} วัน`, html`<select data-change="rp-days" style="width:auto">${[[7, "7 วัน"], [30, "30 วัน"], [90, "90 วัน"], [365, "1 ปี"]].map(([v, l]) => html`<option value="${v}" ${v === days ? "selected" : ""}>${l}</option>`)}</select>`)}
    <div class="grid g4 g-keep2 mb">
      <div class="card kpi"><span class="lbl">${icon("cash", 15)} ยอดขายสุทธิ</span><span class="val">${money(t.revenue)}</span><span class="muted xs">${num(t.orders)} ออเดอร์</span></div>
      <div class="card kpi"><span class="lbl">${icon("receipt", 15)} ตะกร้าเฉลี่ย</span><span class="val">${money(t.avgBasket)}</span></div>
      <div class="card kpi"><span class="lbl">${icon("users", 15)} ผู้ซื้อ</span><span class="val">${num(t.buyers)}</span><span class="muted xs">ใหม่ ${num(t.newBuyers)} · กลับมาซื้อ ${num(t.returningBuyers)}</span></div>
      <div class="card kpi"><span class="lbl">${icon("refund", 15)} คืนเงิน / ส่วนลด</span><span class="val">${money(t.refunded)}</span><span class="muted xs">ส่วนลดรวม ${money(t.discounts)}</span></div></div>
    <div class="grid g2 mb">
      <div class="card"><b>ยอดขายแยกตามหมวดหมู่</b>${r.byCategory.length ? hbars(r.byCategory.map((c) => ({ label: `${c.name} (กำไร ${money(c.profit)})`, value: c.revenue })), { fmtv: money }) : empty("ยังไม่มีข้อมูล", "chart")}</div>
      <div class="card"><b>สินค้าทำกำไรสูงสุด</b>${r.topProfit.length ? hbars(r.topProfit.map((c) => ({ label: `${c.name} (${c.qty} ชิ้น)`, value: c.profit })), { color: "var(--success)", fmtv: money }) : empty("ยังไม่มีข้อมูล", "chart")}</div></div>
    <div class="grid g2 mb">
      <div class="card"><b>ช่วงเวลาที่ขายดี (เวลาไทย)</b><div class="muted xs mb">${r.hours.some(Boolean) ? `ขายดีที่สุด ${peak}:00–${peak + 1}:00 น. — เหมาะกับการปล่อยโปร/ประกาศ` : "ยังไม่มีข้อมูล"}</div>${chartSvg(r.hours.map((_, i) => i + "น."), hourSeries, { h: 180 })}</div>
      <div class="card"><b>วันในสัปดาห์</b><div class="muted xs mb">&nbsp;</div>${chartSvg(WD, wdSeries, { h: 180 })}</div></div>
    <div class="grid g2">
      <div class="card"><b>ช่องทางเติมเงิน</b>${r.channels.length ? hbars(r.channels.map((c) => ({ label: `${c.channel} (${c.n} ครั้ง)`, value: c.amount })), { fmtv: money }) : empty("ยังไม่มีการเติมเงิน", "wallet")}</div>
      <div class="card"><b>คูปองที่ใช้บ่อย</b>${r.coupons.length ? hbars(r.coupons.map((c) => ({ label: `${c.code} (ลดไป ${money(c.saved)})`, value: c.n })), { fmtv: (v) => v + " ครั้ง" }) : empty("ยังไม่มีการใช้คูปอง", "ticket")}</div></div>`);
}
onMany({ "rp-days": (el) => { days = +el.value; render(); } });
