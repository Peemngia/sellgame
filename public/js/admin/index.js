import { api, state, html, icon, mount, $, $$, on, onMany, toast, fail, baht } from "../lib.js";
import { navigate } from "../router.js";
import { loadingBox } from "./ui.js";

const isAdmin = () => state.user.role === "admin";
const NAV = [
  ["", "ภาพรวม", "dash", "staff"], ["ai", "AI ผู้ช่วยสั่งงาน", "robot", "admin", "NEW"],
  ["grp", "งานขาย"], ["products", "สินค้าและสต็อก", "box", "staff"], ["categories", "หมวดหมู่", "list", "staff"], ["orders", "ออเดอร์", "receipt", "staff"], ["reports", "รายงานวิเคราะห์", "chart", "staff"], ["topups", "เติมเงิน", "wallet", "staff", "topups"], ["coupons", "คูปอง / กิ๊ฟโค้ด", "ticket", "admin"],
  ["grp", "ลูกค้า"], ["users", "สมาชิก", "users", "staff"], ["tickets", "ตั๋วแจ้งปัญหา", "chat", "staff", "tickets"], ["reviews", "รีวิว", "star", "staff", "reviews"],
  ["grp", "ร้านค้า", "admin"], ["content", "แบนเนอร์ / FAQ", "image", "admin"], ["gacha", "สุ่มรางวัล", "dice", "admin"], ["broadcast", "ส่งประกาศ", "megaphone", "admin"],
  ["grp", "ระบบ", "admin"], ["settings", "ตั้งค่าร้าน", "cog", "admin"], ["logs", "บันทึกและสำรองข้อมูล", "audit", "admin"],
];
const PAGES = {
  "": () => import("./dashboard.js"), ai: () => import("./ai.js"),
  products: () => import("./catalog.js"), categories: () => import("./catalog.js"),
  reports: () => import("./reports.js"), orders: () => import("./sales.js"), topups: () => import("./sales.js"), coupons: () => import("./sales.js"),
  users: () => import("./people.js"), tickets: () => import("./people.js"), reviews: () => import("./people.js"),
  content: () => import("./site.js"), gacha: () => import("./site.js"), broadcast: () => import("./site.js"), settings: () => import("./site.js"), logs: () => import("./site.js"),
};
let counts = { topups: 0, tickets: 0, reviews: 0 };

export function shell() {
  mount($("#shell"), html`<div class="admin"><aside class="side" id="side"><a class="brand" href="/admin"><img src="${state.boot.site.logoUrl}" alt="">${state.boot.site.storeName}<span class="badge accent" style="margin-left:4px">${state.user.role}</span></a><nav id="side-nav"></nav>
      <div style="margin-top:auto" class="stack-s"><a href="/">${icon("store", 18)} ดูหน้าร้าน</a><a href="#" data-act="theme">${icon("moon", 18)} สลับธีม</a><a href="#" data-act="logout">${icon("logout", 18)} ออกจากระบบ</a></div></aside>
    <div><div class="atop"><button class="icon-btn" data-act="adm-menu" aria-label="เมนู">${icon("menu")}</button><b>หลังบ้าน</b><span></span></div><main class="amain" id="aview"></main></div></div>`);
  drawNav("");
  refreshCounts();
}
function drawNav(cur) {
  const nav = $("#side-nav"); if (!nav) return;
  const role = state.user.role;
  let skip = false;
  mount(nav, html`${NAV.map(([k, t, ic, perm, extra]) => {
    if (k === "grp") { skip = ic === "admin" && role !== "admin"; return skip ? "" : html`<div class="grp">${t}</div>`; }
    if (skip || (perm === "admin" && role !== "admin")) return "";
    return html`<a href="/admin${k ? "/" + k : ""}" class="${k === cur ? "on" : ""}">${icon(ic, 18)} ${t}${extra === "NEW" ? html`<span class="badge accent" style="margin-left:auto">AI</span>` : counts[extra] ? html`<span class="cnt">${counts[extra]}</span>` : ""}</a>`;
  })}`);
}
export async function refreshCounts() {
  try { const d = await api.get("/admin/dashboard?days=1"); counts = d.pending; drawNav(currentKey); } catch {}
}
let currentKey = "";
window.addEventListener("gh:admin-event", () => refreshCounts());
on("adm-menu", () => $("#side").classList.toggle("open"));
document.addEventListener("click", (e) => { if (e.target.closest("#side a")) $("#side")?.classList.remove("open"); });

export async function handle(path) {
  const rest = path.replace(/^\/admin\/?/, "").split("/").filter(Boolean);
  const key = rest[0] || "";
  const loader = PAGES[key];
  if (!loader) { mount($("#aview"), html`<div class="empty card">ไม่พบหน้านี้</div>`); return; }
  const adminOnly = NAV.find((n) => n[0] === key)?.[3] === "admin";
  if (adminOnly && !isAdmin()) { mount($("#aview"), html`<div class="empty card">${icon("lock", 40)}<p>หน้านี้สำหรับผู้ดูแลระบบ (Admin) เท่านั้น</p></div>`); return; }
  currentKey = key; drawNav(key);
  mount($("#aview"), loadingBox());
  const mod = await loader();
  await mod.render(key, rest.slice(1)).catch((e) => { mount($("#aview"), html`<div class="empty card">${icon("alert", 40)}<p>${e.message}</p></div>`); });
}
