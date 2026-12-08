import { api, state, html, raw, icon, baht, num, mount, $, on, onMany, toast, fail, stars, ago, dOnly, debounce, modal, confirmBox } from "../lib.js";
import { route, navigate, current } from "../router.js";
import { addToCart, openCart } from "../cart.js";
import { openAuth } from "../auth.js";

const timers = new Set();
export function startCountdowns() {
  const tick = () => document.querySelectorAll("[data-ends]").forEach((el) => {
    const ms = new Date(el.dataset.ends) - Date.now();
    if (ms <= 0) { el.textContent = "สิ้นสุดแล้ว"; return; }
    const h = Math.floor(ms / 3600e3), m = Math.floor((ms % 3600e3) / 60e3), s = Math.floor((ms % 60e3) / 1e3);
    el.textContent = (h >= 24 ? Math.floor(h / 24) + " วัน " : "") + [h % 24, m, s].map((x) => String(x).padStart(2, "0")).join(":");
  });
  tick(); const id = setInterval(tick, 1000); timers.add(id);
}
export const stopCountdowns = () => { timers.forEach(clearInterval); timers.clear(); };

export function productCard(p) {
  const out = p.stock <= 0;
  const pct = p.onSale ? Math.round((1 - p.finalPrice / p.price) * 100) : 0;
  return html`<a class="pcard ${out ? "soldout" : ""}" href="/product/${p.id}">
    <div class="pimg"><img src="${p.image}" alt="" loading="lazy">
      <div class="ptags">${pct ? html`<span class="badge danger">-${pct}%</span>` : ""}${p.featured ? html`<span class="badge accent">${icon("fire", 12)} แนะนำ</span>` : ""}${out ? html`<span class="badge">หมด</span>` : p.stock <= 3 ? html`<span class="badge warn">เหลือ ${p.stock}</span>` : ""}</div>
      ${state.user ? html`<button class="fav" data-act="fav" data-id="${p.id}" aria-label="ถูกใจ">${icon(p.favorite ? "heart" : "heart0", 17)}</button>` : ""}
    </div>
    <div class="pbody"><div class="pname">${p.name}</div>
      <div class="row gap-s small muted">${p.rating ? html`${stars(p.rating, 12)} <span>${p.rating} (${p.reviewCount})</span>` : html`<span>ยังไม่มีรีวิว</span>`}<span style="margin-left:auto">ขายแล้ว ${num(p.sold)}</span></div>
      <div class="row between" style="margin-top:auto"><div class="price">${baht(p.finalPrice)}${p.onSale ? html`<s>${baht(p.price)}</s>` : ""}</div>
        ${p.onSale && p.saleEndsAt ? html`<span class="countdown" data-ends="${p.saleEndsAt}"></span>` : ""}</div>
    </div></a>`;
}
export const skeletonGrid = (n = 8) => html`<div class="grid auto">${Array.from({ length: n }, () => html`<div class="skeleton" style="height:290px"></div>`)}</div>`;

onMany({
  fav: async (el, e) => {
    e.preventDefault(); e.stopPropagation();
    const r = await api.post("/favorites/" + el.dataset.id);
    el.innerHTML = icon(r.favorite ? "heart" : "heart0", 17).s;
    toast(r.favorite ? "เพิ่มในรายการโปรดแล้ว" : "นำออกจากรายการโปรดแล้ว", "success", 1500);
    if (current.path === "/favorites") renderFavorites();
  },
});

// ---------- /shop ----------
const catIcon = (c) => (c.icon ? icon(c.icon, 15) : "");
function catBar() {
  const cats = state.boot.categories, tops = cats.filter((c) => !c.parentId);
  const sel = cats.find((c) => String(c.id) === String(F.cat));
  const topId = sel ? (sel.parentId || sel.id) : 0;
  const subs = cats.filter((c) => c.parentId && c.parentId === topId);
  return html`<div class="chips"><button class="chip ${!F.cat ? "on" : ""}" data-act="shop-cat" data-id="">ทั้งหมด</button>${tops.map((c) => html`<button class="chip ${topId === c.id ? "on" : ""}" data-act="shop-cat" data-id="${c.id}">${raw(catIcon(c).s || "")}${c.name}<small class="cnt">${c.count ?? ""}</small></button>`)}</div>
  ${subs.length ? html`<div class="chips sub mt-s"><button class="chip sm ${String(F.cat) === String(topId) ? "on" : ""}" data-act="shop-cat" data-id="${topId}">ทุกหมวดย่อย</button>${subs.map((c) => html`<button class="chip sm ${String(F.cat) === String(c.id) ? "on" : ""}" data-act="shop-cat" data-id="${c.id}">${c.name}<small class="cnt">${c.count ?? ""}</small></button>`)}</div>` : ""}`;
}
const F = { cat: "", q: "", sort: "", min: "", max: "", instock: false, sale: false };
route("/shop", async ({ query }) => {
  Object.assign(F, { cat: query.cat || "", q: query.q || "", sort: query.sort || "", min: query.min || "", max: query.max || "", instock: query.instock === "1", sale: query.sale === "1" });
  const cats = state.boot.categories;
  mount($("#view"), html`<div class="container section" style="margin-top:20px">
    <div class="row between wrap gap mb"><h1>เลือกซื้อสินค้า</h1>
      <div class="row gap wrap"><div class="search-box" style="min-width:220px">${icon("search", 16)}<input type="search" id="shop-q" data-input="shop-q" placeholder="ค้นหาสินค้า..." value="${F.q}"></div>
      <select data-change="shop-sort" aria-label="เรียงลำดับ" style="width:auto"><option value="">แนะนำ</option><option value="popular">ขายดี</option><option value="new">ใหม่ล่าสุด</option><option value="price_asc">ราคาต่ำ → สูง</option><option value="price_desc">ราคาสูง → ต่ำ</option><option value="rating">คะแนนรีวิว</option></select></div></div>
    <div id="shop-cats" class="mb">${catBar()}</div>
    <div class="row gap wrap mb small"><label class="check"><input type="checkbox" data-change="shop-flag" data-k="instock" ${F.instock ? "checked" : ""}> มีสินค้าเท่านั้น</label>
      <label class="check"><input type="checkbox" data-change="shop-flag" data-k="sale" ${F.sale ? "checked" : ""}> กำลังลดราคา</label>
      <span class="muted">ราคา</span><input type="number" style="width:90px" min="0" placeholder="ต่ำสุด" data-input="shop-price" data-k="min" value="${F.min}"><span>–</span><input type="number" style="width:90px" min="0" placeholder="สูงสุด" data-input="shop-price" data-k="max" value="${F.max}">
      <span class="muted" id="shop-count"></span></div>
    <div id="shop-grid">${skeletonGrid()}</div></div>`);
  $("[data-change=shop-sort]").value = F.sort;
  await loadShop();
});
async function loadShop() {
  const p = new URLSearchParams();
  if (F.cat) p.set("cat", F.cat); if (F.q) p.set("q", F.q); if (F.sort) p.set("sort", F.sort); if (F.min) p.set("min", F.min); if (F.max) p.set("max", F.max); if (F.instock) p.set("instock", "1"); if (F.sale) p.set("sale", "1");
  history.replaceState({}, "", "/shop" + (p.toString() ? "?" + p : ""));
  const r = await api.get("/products?" + p);
  const g = $("#shop-grid"); if (!g) return;
  $("#shop-count").textContent = `พบ ${r.total} รายการ`;
  stopCountdowns();
  mount(g, r.products.length ? html`<div class="grid auto">${r.products.map(productCard)}</div>` : html`<div class="empty">${icon("search", 40)}<p>ไม่พบสินค้าที่ตรงกับเงื่อนไข</p><button class="btn mt" data-act="shop-reset">ล้างตัวกรอง</button></div>`);
  startCountdowns();
}
const reload = debounce(loadShop, 350);
onMany({
  "shop-q": (el) => { F.q = el.value.trim(); reload(); },
  "shop-sort": (el) => { F.sort = el.value; loadShop(); },
  "shop-price": (el) => { F[el.dataset.k] = el.value; reload(); },
  "shop-flag": (el) => { F[el.dataset.k] = el.checked; loadShop(); },
  "shop-cat": (el) => { F.cat = el.dataset.id; mount($("#shop-cats"), catBar()); loadShop(); },
  "shop-reset": () => navigate("/shop"),
});

// ---------- /favorites ----------
async function renderFavorites() {
  const r = await api.get("/products?fav=1");
  stopCountdowns();
  mount($("#view"), html`<div class="container section" style="margin-top:20px"><h1 class="mb">${icon("heart", 26)} รายการโปรด</h1>
    ${r.products.length ? html`<div class="grid auto">${r.products.map(productCard)}</div>` : html`<div class="empty card">${icon("heart0", 40)}<p>ยังไม่มีสินค้าที่ถูกใจ กดรูปหัวใจที่สินค้าเพื่อบันทึกไว้</p></div>`}</div>`);
  startCountdowns();
}
route("/favorites", renderFavorites, { auth: true });

// ---------- /product/:id ----------
let cur = null, qty = 1;
route("/product/:id", async ({ params }) => {
  mount($("#view"), html`<div class="container section"><div class="loading"><span class="spinner"></span></div></div>`);
  const r = await api.get("/products/" + params.id).catch((e) => { mount($("#view"), html`<div class="container section"><div class="empty card">${icon("alert", 40)}<p>${e.message}</p><a class="btn mt" href="/shop">กลับไปหน้าร้าน</a></div></div>`); return null; });
  if (!r) return;
  cur = r; qty = 1; drawProduct();
});
function drawProduct() {
  const { product: p, reviews, related, me, category } = cur;
  const pct = p.onSale ? Math.round((1 - p.finalPrice / p.price) * 100) : 0;
  document.title = p.name + " | " + state.boot.site.storeName;
  stopCountdowns();
  mount($("#view"), html`<div class="container section" style="margin-top:20px">
    <div class="small muted mb"><a href="/shop">ร้านค้า</a> › <a href="/shop?cat=${category.id}">${category.name}</a></div>
    <div class="detail">
      <div><div class="pimg"><img src="${p.image}" alt="${p.name}"></div></div>
      <div class="stack">
        <div><h1>${p.name}</h1>
          <div class="row gap wrap small muted mt-s">${p.rating ? html`${stars(p.rating)} <b>${p.rating}</b> (${p.reviewCount} รีวิว)` : "ยังไม่มีรีวิว"} · ขายแล้ว ${num(p.sold)} · เข้าชม ${num(p.views)}</div></div>
        <div class="card flat"><div class="row gap wrap" style="align-items:baseline"><span class="price" style="font-size:1.9rem">${baht(p.finalPrice)}</span>${p.onSale ? html`<s class="muted">${baht(p.price)}</s><span class="badge danger">ลด ${pct}%</span>` : ""}</div>
          ${p.onSale && p.saleEndsAt ? html`<div class="small mt-s">โปรโมชั่นหมดใน <span class="countdown" data-ends="${p.saleEndsAt}"></span></div>` : ""}
          ${state.user && state.user.tier.discount ? html`<div class="small mt-s up">${icon("crown", 14)} สมาชิก ${state.user.tier.name} ลดเพิ่ม ${state.user.tier.discount}% ที่ตะกร้า</div>` : ""}</div>
        <div><div class="row between small mb" style="margin-bottom:4px"><span>${p.stock > 0 ? html`คงเหลือ <b>${p.stock}</b> ชิ้น` : html`<b class="down">สินค้าหมดชั่วคราว</b>`}</span><span class="muted">รับประกัน ${p.warrantyHours >= 24 ? Math.round(p.warrantyHours / 24) + " วัน" : p.warrantyHours + " ชม."}</span></div>
          <div class="stockbar ${p.stock === 0 ? "out" : p.stock <= 3 ? "low" : ""}"><i style="width:${Math.min(100, p.stock * 10)}%"></i></div></div>
        ${p.stock > 0 ? html`<div class="row gap wrap"><div class="qty"><button data-act="pd-qty" data-d="-1" aria-label="ลด">−</button><span id="pd-qty">${qty}</span><button data-act="pd-qty" data-d="1" aria-label="เพิ่ม">+</button></div>
          <button class="btn primary lg grow" data-act="pd-buy">${icon("bolt")} ซื้อทันที</button><button class="btn lg" data-act="pd-cart">${icon("cart")} ใส่ตะกร้า</button></div>` :
          html`<button class="btn lg block" data-act="pd-restock">${icon("bell")} ${me.restockSub ? "ยกเลิกการแจ้งเตือน" : "แจ้งเตือนเมื่อมีสินค้า"}</button>`}
        <div class="row gap-s wrap">${state.user ? html`<button class="btn sm" data-act="pd-fav">${icon(me.favorite ? "heart" : "heart0", 15)} ${me.favorite ? "ถูกใจแล้ว" : "ถูกใจ"}</button>` : ""}
          <button class="btn sm" data-act="copy" data-text="${location.href}">${icon("share", 15)} แชร์ลิงก์</button></div>
        <div class="card flat small stack-s">${p.description ? html`<div style="white-space:pre-line">${p.description}</div>` : ""}${p.details ? html`<div class="muted" style="white-space:pre-line">${p.details}</div>` : ""}
          <div class="row gap-s muted">${icon("zap", 14)} ส่งรหัสอัตโนมัติทันที · ${icon("shield", 14)} แจ้งเคลมได้ผ่านระบบ</div></div>
        ${p.tags.length ? html`<div class="row gap-s wrap">${p.tags.map((t) => html`<a class="badge" href="/shop?q=${encodeURIComponent(t)}">#${t}</a>`)}</div>` : ""}
      </div></div>
    <div class="section"><div class="section-head"><h2>รีวิวจากผู้ซื้อ (${p.reviewCount})</h2>${me.canReview ? html`<button class="btn sm" data-act="pd-review">${icon("edit", 14)} ${me.myReview ? "แก้ไขรีวิว" : "เขียนรีวิว"}</button>` : ""}</div>
      <div class="card">${reviews.length ? reviews.map((r) => html`<div class="review"><div class="row between"><div class="row gap-s">${stars(r.rating, 13)}<b class="small">${r.username}</b><span class="badge success">${icon("check", 11)} ซื้อจริง</span></div><span class="xs muted">${ago(r.created_at)}</span></div>
        ${r.comment ? html`<p class="mt-s">${r.comment}</p>` : ""}${r.reply ? html`<div class="reply"><b>ตอบกลับจากร้าน:</b> ${r.reply}</div>` : ""}</div>`) : html`<div class="empty">ยังไม่มีรีวิว${state.user ? " — ซื้อสินค้าแล้วมารีวิวได้เลย" : ""}</div>`}</div></div>
    ${related.length ? html`<div class="section"><div class="section-head"><h2>สินค้าที่เกี่ยวข้อง</h2></div><div class="grid auto">${related.map(productCard)}</div></div>` : ""}
  </div>`);
  startCountdowns();
}
onMany({
  "pd-qty": (el) => { const p = cur.product; qty = Math.max(1, Math.min(Math.min(p.maxQty, p.stock), qty + Number(el.dataset.d))); $("#pd-qty").textContent = qty; },
  "pd-cart": () => { addToCart(cur.product, qty); },
  "pd-buy": () => { addToCart(cur.product, qty); openCart(); },
  "pd-fav": async () => { const r = await api.post("/favorites/" + cur.product.id); cur.me.favorite = r.favorite; drawProduct(); },
  "pd-restock": async () => { if (!state.user) return openAuth("login"); const r = await api.post(`/products/${cur.product.id}/restock-alert`); cur.me.restockSub = r.subscribed; toast(r.subscribed ? "จะแจ้งเตือนเมื่อสินค้ากลับมา" : "ยกเลิกแล้ว", "success"); drawProduct(); },
  "pd-review": () => {
    let rating = cur.me.myReview?.rating || 5;
    const m = modal(html`<form class="stack" data-submit="pd-review-send"><div class="row gap-s" id="rv-stars">${[1, 2, 3, 4, 5].map((i) => html`<button type="button" class="icon-btn" data-act="rv-star" data-n="${i}" style="color:#f59e0b">${icon(i <= rating ? "star" : "star0", 28)}</button>`)}</div>
      <label class="field"><span>ความคิดเห็น</span><textarea name="comment" rows="4" maxlength="600">${cur.me.myReview?.comment || ""}</textarea></label><button class="btn primary">ส่งรีวิว</button></form>`, { title: "รีวิวสินค้า", size: "sm" });
    on("rv-star", (el) => { rating = Number(el.dataset.n); m.el.querySelectorAll("[data-act=rv-star]").forEach((b, i) => (b.innerHTML = icon(i < rating ? "star" : "star0", 28).s)); });
    on("pd-review-send", async (f, d) => { await api.post(`/products/${cur.product.id}/review`, { rating, comment: d.comment }); m.close(); toast("ขอบคุณสำหรับรีวิว!", "success"); const r = await api.get("/products/" + cur.product.id); cur = r; drawProduct(); });
  },
});
