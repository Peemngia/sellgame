import { api, state, html, icon, num, mount, $, on, baht } from "../lib.js";
import { route } from "../router.js";
import { productCard, startCountdowns, stopCountdowns, skeletonGrid } from "./shop.js";

let heroTimer = null, heroIdx = 0;
function heroGo(i) {
  const slides = document.querySelectorAll(".hero-slide"); if (!slides.length) return;
  heroIdx = (i + slides.length) % slides.length;
  slides.forEach((s, k) => s.classList.toggle("on", k === heroIdx));
  document.querySelectorAll(".hero-dots button").forEach((d, k) => d.classList.toggle("on", k === heroIdx));
}
on("hero-go", (el) => { heroGo(Number(el.dataset.i)); startHero(); });
function startHero() { clearInterval(heroTimer); heroTimer = setInterval(() => document.hidden || heroGo(heroIdx + 1), 5500); }

route("/", async () => {
  const b = state.boot, site = b.site;
  document.title = site.storeName + " — " + site.tagline;
  mount($("#view"), html`<div class="container">
    <section class="brand-hero">
      <div class="bh-text"><span class="bh-tag">NO.1 GAME CODE SHOP</span><h1 class="bh-cn">${site.storeName}</h1>
        <p class="bh-sub">${site.tagline}</p>
        <div class="bh-chips"><span>${icon("bolt", 14)} ส่งรหัสทันที</span><span>${icon("shield", 14)} รับประกันทุกรหัส</span><span>${icon("wallet", 14)} เติมเงินอัตโนมัติ</span></div>
        <div class="row gap wrap"><a class="btn accent lg" href="/shop">${icon("store", 18)} เลือกซื้อเลย</a><a class="btn lg" href="/topup" style="background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.25)">${icon("wallet", 18)} เติมเงิน</a></div>
        <div class="bh-stats"><div><b>${num(b.stats.sold)}+</b><span>รหัสที่ส่งมอบแล้ว</span></div><div><b>${num(b.stats.members)}+</b><span>สมาชิก</span></div><div><b>24/7</b><span>ทำงานอัตโนมัติ</span></div></div></div>
      <div class="bh-art"><img src="/assets/hero-ink.svg" alt="${site.storeName}"></div></section>
    <section class="hero mt" aria-roledescription="carousel">
      ${b.banners.map((x, i) => html`<div class="hero-slide ${i === 0 ? "on" : ""}" style="background-image:url('${x.image}')"><div><h1>${x.title}</h1><p>${x.subtitle}</p><a class="btn accent lg" href="${x.link || "/shop"}">เลือกซื้อเลย ${icon("arrow", 16)}</a></div></div>`)}
      ${b.banners.length > 1 ? html`<div class="hero-dots">${b.banners.map((_, i) => html`<button class="${i === 0 ? "on" : ""}" data-act="hero-go" data-i="${i}" aria-label="สไลด์ ${i + 1}"></button>`)}</div>` : ""}
    </section>
    <section class="grid g3 mt">${b.shortcuts.map((s) => html`<div class="card flat feature"><span class="ico">${icon(s.icon in { zap: 1, wallet: 1, shield: 1, gift: 1, star: 1, ticket: 1, fire: 1, crown: 1 } ? s.icon : "zap", 22)}</span><div><b>${s.title}</b><p class="muted small">${s.description}</p></div></div>`)}</section>
    <section class="section"><div class="section-head"><div><h2>หมวดหมู่ยอดนิยม</h2><p>เลือกตามประเภทเกมที่คุณชอบ</p></div><a class="btn sm ghost" href="/shop">ดูทั้งหมด ${icon("arrow", 14)}</a></div>
      <div class="grid g3">${b.categories.filter((c) => c.featured).slice(0, 6).map((c) => html`<a class="cat-tile" href="/shop?cat=${c.id}" style="background-image:url('${c.image}')"><div><b>${c.name}</b><div class="small" style="opacity:.85">${c.description}</div></div></a>`)}</div></section>
    <section class="section" id="home-sale"></section>
    <section class="section"><div class="section-head"><div><h2>${icon("trophy", 22)} สินค้าขายดี</h2><p>ลูกค้าเลือกซื้อมากที่สุด</p></div><a class="btn sm ghost" href="/shop?sort=popular">ดูทั้งหมด ${icon("arrow", 14)}</a></div><div id="home-pop">${skeletonGrid(4)}</div></section>
    <section class="section"><div class="section-head"><div><h2>${icon("spark", 22)} มาใหม่</h2></div><a class="btn sm ghost" href="/shop?sort=new">ดูทั้งหมด ${icon("arrow", 14)}</a></div><div id="home-new">${skeletonGrid(4)}</div></section>
    <section class="section"><div class="card accent"><div class="grid g4">
      <div class="stat"><b>${num(b.stats.members)}+</b><span>สมาชิกทั้งหมด</span></div><div class="stat"><b>${num(b.stats.sold)}+</b><span>รหัสที่ส่งมอบแล้ว</span></div>
      <div class="stat"><b>${num(b.stats.orders)}+</b><span>คำสั่งซื้อสำเร็จ</span></div><div class="stat"><b>24/7</b><span>ระบบทำงานอัตโนมัติ</span></div></div></div></section>
    <section class="section"><div class="section-head"><h2>ซื้อง่ายใน 3 ขั้นตอน</h2></div><div class="grid g3">
      ${[["user", "1. สมัครสมาชิก", "สมัครฟรี ใช้เวลาไม่ถึงนาที"], ["wallet", "2. เติมเครดิต", "PromptPay / TrueMoney / กิ๊ฟโค้ด"], ["bolt", "3. กดซื้อ รับรหัสทันที", "ระบบส่งรหัสให้อัตโนมัติ 24 ชม."]].map(([i, t, d]) => html`<div class="card flat feature"><span class="ico">${icon(i, 22)}</span><div><b>${t}</b><p class="muted small">${d}</p></div></div>`)}</div></section>
    ${b.faqs.length ? html`<section class="section"><div class="section-head"><h2>คำถามที่พบบ่อย</h2><a class="btn sm ghost" href="/faq">ดูทั้งหมด</a></div>${b.faqs.slice(0, 4).map((f) => html`<details class="accordion"><summary>${f.question}${icon("down", 16)}</summary><p>${f.answer}</p></details>`)}</section>` : ""}
  </div>`);
  clearInterval(heroTimer); startHero();
  stopCountdowns();
  const [sale, pop, nw] = await Promise.all([api.get("/products?sale=1&limit=4"), api.get("/products?sort=popular&limit=4"), api.get("/products?sort=new&limit=4")]);
  if ($("#home-sale") && sale.products.length) mount($("#home-sale"), html`<div class="section-head"><div><h2>${icon("fire", 22)} แฟลชเซล</h2><p>ราคาพิเศษ จำนวนจำกัด</p></div><a class="btn sm ghost" href="/shop?sale=1">ดูทั้งหมด ${icon("arrow", 14)}</a></div><div class="grid auto">${sale.products.map(productCard)}</div>`);
  if ($("#home-pop")) mount($("#home-pop"), html`<div class="grid auto">${pop.products.map(productCard)}</div>`);
  if ($("#home-new")) mount($("#home-new"), html`<div class="grid auto">${nw.products.map(productCard)}</div>`);
  startCountdowns();
});
