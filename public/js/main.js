import { api, state, store, html, icon, baht, mount, $, $$, on, onMany, toast, fail, esc, num } from "./lib.js";
import { route, navigate, render, setHooks, current } from "./router.js";
import { cartCount, updateBadge, openCart } from "./cart.js";
import { refreshMe, openAuth } from "./auth.js";
import "./pages/home.js"; import "./pages/shop.js"; import "./pages/account.js"; import "./pages/rewards.js"; import "./pages/info.js"; import "./pages/leaderboard.js";
import "./pages/extras.js";
import { hideSplash } from "./fx.js";
import { mountAssistant } from "./pages/assistant.js";
import { stopCountdowns } from "./pages/shop.js";

let layout = null, adminMod = null;
const isStaff = () => state.user && (state.user.role === "admin" || state.user.role === "staff");

function applyTheme() {
  const s = state.boot.site; let st = $("#site-style");
  if (!st) { st = document.createElement("style"); st.id = "site-style"; document.head.appendChild(st); }
  st.textContent = `:root{--primary:${s.primaryColor};--accent:${s.accentColor};--accent-soft:color-mix(in srgb,${s.accentColor} 12%,var(--surface))}:root[data-theme=dark]{--primary:#e8ecf4;--accent-soft:color-mix(in srgb,${s.accentColor} 22%,var(--surface))}`;
  const logo = $("link[rel=icon]"); if (logo && s.logoUrl) logo.href = s.logoUrl;
}
const NAV = [["/", "หน้าแรก", "home"], ["/shop", "สินค้า", "store"], ["/topup", "เติมเงิน", "wallet"], ["/rewards", "รางวัล", "gift"], ["/leaderboard", "อันดับ", "trophy"], ["/faq", "ช่วยเหลือ", "help"]];
const active = (href) => (href === "/" ? current.path === "/" : current.path.startsWith(href));

function shopShell() {
  const s = state.boot.site;
  mount($("#shell"), html`
    ${s.showAnnouncement && s.announcement ? html`<div class="announce" role="note">${icon("megaphone", 14)} ${s.announcement}</div>` : ""}
    <header class="topbar"><div class="container">
      <a class="brand" href="/"><img src="${s.logoUrl}" alt=""><b>${s.storeName}</b></a>
      <nav class="navlinks" aria-label="เมนูหลัก">${NAV.map(([h, n]) => html`<a href="${h}" data-nav="${h}">${n}</a>`)}</nav>
      <form class="search-box nav-search" data-submit="nav-search">${icon("search", 16)}<input type="search" name="q" placeholder="ค้นหาสินค้า..." aria-label="ค้นหา"></form>
      <div class="row gap-s" id="hdr-right" style="margin-left:auto"></div></div></header>
    <main id="view"></main>
    <footer class="footer"><div class="container"><div class="grid g3"><div><div class="brand" style="color:var(--text)"><img src="${s.logoUrl}" alt=""><b>${s.storeName}</b></div><p class="mt-s">${s.description}</p></div>
      <div class="stack-s"><b style="color:var(--text)">เมนู</b><a href="/shop">สินค้าทั้งหมด</a><a href="/howto">วิธีสั่งซื้อ</a><a href="/faq">คำถามที่พบบ่อย</a><a href="/terms">เงื่อนไขการใช้บริการ</a></div>
      <div class="stack-s"><b style="color:var(--text)">ติดต่อ</b><a href="/contact">ช่องทางติดต่อ</a><a href="/tickets">แจ้งปัญหา / เคลม</a></div></div>
      <p class="mt-l xs">© ${new Date().getFullYear()} ${s.storeName}. สงวนลิขสิทธิ์</p></div></footer>
    <nav class="bottomnav" aria-label="เมนูมือถือ">${[["/", "หน้าแรก", "home"], ["/shop", "สินค้า", "store"], ["/topup", "เติมเงิน", "wallet"], ["/orders", "ออเดอร์", "receipt"], ["/profile", "บัญชี", "user"]].map(([h, n, i]) => html`<a href="${h}" data-nav="${h}">${icon(i, 22)}<span>${n}</span></a>`)}</nav>
    <div class="ticker" id="ticker" aria-live="polite"></div>`);
  drawHeader(); mountAssistant();
}
function drawHeader() {
  const el = $("#hdr-right"); if (!el) return;
  const u = state.user;
  mount(el, html`
    ${u ? html`<a class="wallet-chip hide-m" href="/wallet" title="กระเป๋าเงิน">${icon("wallet", 16)} <span data-bal>${baht(u.balance)}</span></a>` : ""}
    <button class="icon-btn" data-act="theme" aria-label="สลับธีม">${icon(document.documentElement.dataset.theme === "dark" ? "sun" : "moon")}</button>
    ${u ? html`<a class="icon-btn" href="/notifications" aria-label="แจ้งเตือน">${icon("bell")}<span class="dot ${state.unread ? "" : "hide"}" data-unread>${state.unread}</span></a>` : ""}
    <button class="icon-btn" data-act="cart-open" aria-label="ตะกร้า">${icon("cart")}<span class="dot ${cartCount() ? "" : "hide"}" data-cart-badge>${cartCount()}</span></button>
    ${u ? html`<div class="dropdown" id="user-dd"><button class="icon-btn" data-act="dd-toggle" aria-label="บัญชี" aria-haspopup="true" style="background:var(--accent-soft);color:var(--accent);font-weight:700">${u.username[0].toUpperCase()}</button>
      <div class="dropdown-menu"><div style="padding:8px 12px"><b>${u.username}</b><div class="xs muted">${baht(u.balance)} · ${u.tier.name}</div></div><hr class="divider" style="margin:4px 0">
        <a href="/profile">${icon("user", 16)} โปรไฟล์</a><a href="/orders">${icon("receipt", 16)} ประวัติสั่งซื้อ</a><a href="/wallet">${icon("wallet", 16)} กระเป๋าเงิน</a><a href="/favorites">${icon("heart", 16)} รายการโปรด</a><a href="/rewards">${icon("gift", 16)} ศูนย์รางวัล</a><a href="/tickets">${icon("ticket", 16)} แจ้งปัญหา</a>
        ${isStaff() ? html`<a href="/admin">${icon("dash", 16)} หลังบ้าน (Admin)</a>` : ""}<hr class="divider" style="margin:4px 0"><button data-act="logout">${icon("logout", 16)} ออกจากระบบ</button></div></div>` :
      html`<button class="btn sm hide-m" data-act="login">เข้าสู่ระบบ</button><button class="btn sm primary" data-act="register">สมัครสมาชิก</button>`}`);
  $$("[data-nav]").forEach((a) => a.classList.toggle("on", active(a.dataset.nav)));
}
window.addEventListener("gh:user", () => { if (layout === "shop") drawHeader(); updateBadge(); });
window.addEventListener("gh:login", connectStream);
window.addEventListener("gh:logout", connectStream);

onMany({
  reload: () => location.reload(),
  theme: () => { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; store.set("gh_theme", t); if (layout === "shop") drawHeader(); window.dispatchEvent(new Event("gh:theme")); },
  "dd-toggle": (el) => el.closest(".dropdown").classList.toggle("open"),
  "nav-search": (f, d) => navigate("/shop?q=" + encodeURIComponent(d.q || "")),
});
document.addEventListener("click", (e) => { if (!e.target.closest(".dropdown")) $$(".dropdown.open").forEach((d) => d.classList.remove("open")); if (e.target.closest(".dropdown-menu a")) $$(".dropdown.open").forEach((d) => d.classList.remove("open")); });

// ---------- realtime ----------
let es = null;
function connectStream() {
  es?.close();
  if (!("EventSource" in window)) return;
  es = new EventSource("/api/stream" + (state.token ? "?token=" + encodeURIComponent(state.token) : ""));
  es.addEventListener("purchase", (e) => { if (state.boot.site.features.liveToast && layout === "shop") liveToast(JSON.parse(e.data)); });
  es.addEventListener("notification", (e) => { const n = JSON.parse(e.data); state.unread++; toast(n.title + (n.body ? " — " + n.body : ""), "info", 5000); if (layout === "shop") drawHeader(); });
  es.addEventListener("wallet", async () => { await refreshMe(); });
  es.addEventListener("broadcast", (e) => { const n = JSON.parse(e.data); toast("📢 " + n.title, "info", 6000); });
  es.addEventListener("admin_event", (e) => { const n = JSON.parse(e.data); if (layout === "admin") { toast(n.text, "info", 5000); window.dispatchEvent(new Event("gh:admin-event")); } });
}
function liveToast(d) {
  const box = $("#ticker"); if (!box) return;
  const el = document.createElement("div"); el.className = "ticker-item";
  el.innerHTML = `${icon("cart", 18).s}<div><b>${esc(d.user)}</b> เพิ่งซื้อ<br><span class="muted">${esc(String(d.product).slice(0, 40))}${d.more ? ` และอีก ${d.more} รายการ` : ""}</span></div>`;
  box.appendChild(el); requestAnimationFrame(() => el.classList.add("in"));
  setTimeout(() => { el.classList.remove("in"); setTimeout(() => el.remove(), 400); }, 5000);
  while (box.children.length > 2) box.firstChild.remove();
}

// ---------- layout switching ----------
setHooks({
  async before(opts) {
    stopCountdowns();
    const want = opts.admin ? "admin" : "shop";
    if (want === "shop") {
      if (layout !== "shop" || !$("#view")) { layout = "shop"; shopShell(); }
      else drawHeader();
      document.title = state.boot.site.storeName;
      const s = state.boot.site;
      if (s.maintenanceMode && !isStaff() && !opts.public) {
        mount($("#view"), html`<div class="container maint">${icon("wrench", 56)}<h1>ปิดปรับปรุงชั่วคราว</h1><p class="muted">${s.maintenanceMessage}</p>${!state.user ? html`<button class="btn" data-act="login">เข้าสู่ระบบ (ผู้ดูแล)</button>` : ""}</div>`);
        return true;
      }
    } else {
      if (!isStaff()) { layout = "shop"; shopShell(); mount($("#view"), html`<div class="container section"><div class="empty card">${icon("lock", 44)}<h2>พื้นที่สำหรับผู้ดูแลระบบ</h2><p>${state.user ? "บัญชีของคุณไม่มีสิทธิ์เข้าถึง" : "กรุณาเข้าสู่ระบบด้วยบัญชีผู้ดูแล"}</p>${!state.user ? html`<button class="btn primary mt" data-act="login">เข้าสู่ระบบ</button>` : ""}</div></div>`); return true; }
      if (layout !== "admin") { layout = "admin"; adminMod = adminMod || (await import("./admin/index.js")); adminMod.shell(); document.title = "หลังบ้าน | " + state.boot.site.storeName; }
    }
  },
});
route("/admin*", async () => { adminMod = adminMod || (await import("./admin/index.js")); await adminMod.handle(location.pathname); }, { admin: true });
window.addEventListener("gh:login", () => { if (layout === "shop") drawHeader(); });
window.addEventListener("gh:logout", () => { if (layout === "admin") { layout = null; } });

// ---------- boot ----------
(async function boot() {
  try {
    state.boot = await api.get("/bootstrap");
    applyTheme();
    const ref = new URLSearchParams(location.search).get("ref"); if (ref) store.set("gh_ref", ref);
    await refreshMe();
    connectStream();
    updateBadge();
    await render();
    hideSplash();
    if (ref && !state.user) openAuth("register");
  } catch (e) {
    hideSplash();
    $("#shell").innerHTML = `<div class="maint"><h2>เชื่อมต่อเซิร์ฟเวอร์ไม่ได้</h2><p class="muted">${esc(e.message)}</p><button class="btn" data-act="reload">ลองใหม่</button></div>`;
  }
})();
