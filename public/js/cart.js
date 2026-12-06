import { api, state, store, html, icon, baht, toast, fail, esc, modal, on, mount, $ } from "./lib.js";
import { navigate } from "./router.js";

export const cartCount = () => state.cart.reduce((s, i) => s + i.qty, 0);
export function addToCart(p, qty = 1) {
  if (p.stock <= 0) return toast("สินค้าหมดสต็อก", "error");
  const max = Math.min(p.maxQty || 10, p.stock);
  const it = state.cart.find((i) => i.productId === p.id);
  if (it) { it.qty = Math.min(max, it.qty + qty); it.max = max; it.price = p.finalPrice; }
  else state.cart.push({ productId: p.id, qty: Math.min(qty, max), name: p.name, price: p.finalPrice, image: p.image, max });
  store.saveCart(); updateBadge();
  toast(`เพิ่ม "${p.name.slice(0, 30)}" ลงตะกร้าแล้ว`, "success", 1800);
}
export function updateBadge() {
  document.querySelectorAll("[data-cart-badge]").forEach((el) => { const n = cartCount(); el.textContent = n; el.classList.toggle("hide", !n); });
}

let drawer = null, scrim = null, quote = null, coupon = "";
export function openCart() {
  if (!drawer) {
    scrim = document.createElement("div"); scrim.className = "scrim"; scrim.addEventListener("click", closeCart);
    drawer = document.createElement("aside"); drawer.className = "drawer"; drawer.setAttribute("aria-label", "ตะกร้าสินค้า");
    document.body.append(scrim, drawer);
  }
  requestAnimationFrame(() => { drawer.classList.add("in"); scrim.classList.add("in"); });
  document.body.classList.add("no-scroll");
  return refreshCart();
}
export function closeCart() { drawer?.classList.remove("in"); scrim?.classList.remove("in"); if (!document.querySelector(".modal-wrap")) document.body.classList.remove("no-scroll"); }

export async function refreshCart() {
  if (!drawer) return;
  quote = null;
  if (state.user && state.cart.length) {
    try { quote = await api.post("/cart/quote", { items: state.cart.map((i) => ({ productId: i.productId, qty: i.qty })), couponCode: coupon || undefined }); }
    catch (e) { if (coupon) { coupon = ""; toast(e.message, "error"); return refreshCart(); } quote = { error: e.message }; }
  }
  const total = quote && !quote.error ? quote.total : state.cart.reduce((s, i) => s + i.price * i.qty, 0);
  mount(drawer, html`
    <div class="drawer-head"><h3>${icon("cart")} ตะกร้าสินค้า</h3><button class="icon-btn" data-act="cart-close" aria-label="ปิด">${icon("x")}</button></div>
    <div class="drawer-body">
      ${!state.cart.length ? html`<div class="empty">${icon("cart", 40)}<p>ตะกร้ายังว่างอยู่</p><a class="btn mt" href="/shop" data-act="cart-close">เลือกซื้อสินค้า</a></div>` :
        state.cart.map((i) => html`<div class="cart-line">
          <img src="${i.image}" alt="" loading="lazy">
          <div><div class="bold small">${i.name}</div><div class="muted small">${baht(i.price)} ต่อชิ้น</div>
            <div class="row gap-s mt-s"><div class="qty"><button data-act="cart-dec" data-id="${i.productId}" aria-label="ลด">−</button><span>${i.qty}</span><button data-act="cart-inc" data-id="${i.productId}" aria-label="เพิ่ม">+</button></div>
            <button class="icon-btn" data-act="cart-del" data-id="${i.productId}" aria-label="ลบ">${icon("trash", 16)}</button></div></div>
          <b>${baht(i.price * i.qty)}</b></div>`)}
    </div>
    ${state.cart.length ? html`<div class="drawer-foot stack">
      ${state.user ? html`<form class="input-group" data-submit="cart-coupon"><input name="code" placeholder="โค้ดส่วนลด" value="${coupon}" autocomplete="off"><button class="btn">ใช้โค้ด</button></form>` : ""}
      ${quote && !quote.error ? html`
        <div class="row between small"><span class="muted">ยอดรวม</span><span>${baht(quote.subtotal)}</span></div>
        ${quote.tierDiscount ? html`<div class="row between small"><span class="muted">ส่วนลดระดับ ${quote.tier.name} (${quote.tier.discount}%)</span><span class="up">-${baht(quote.tierDiscount)}</span></div>` : ""}
        ${quote.discount ? html`<div class="row between small"><span class="muted">โค้ด ${quote.coupon}</span><span class="up">-${baht(quote.discount)}</span></div>` : ""}
        ${quote.fee ? html`<div class="row between small"><span class="muted">ค่าธรรมเนียม</span><span>+${baht(quote.fee)}</span></div>` : ""}
        <div class="row between small"><span class="muted">เครดิตของคุณ</span><span class="${quote.balance < quote.total ? "down" : ""}">${baht(quote.balance)}</span></div>` : ""}
      ${quote?.error ? html`<div class="badge danger" style="white-space:normal">${quote.error}</div>` : ""}
      <div class="row between"><b>ยอดชำระ</b><b style="font-size:1.3rem">${baht(total)}</b></div>
      ${!state.user ? html`<button class="btn primary lg block" data-act="cart-login">เข้าสู่ระบบเพื่อสั่งซื้อ</button>` :
        quote && !quote.error && quote.balance < quote.total ? html`<a class="btn accent lg block" href="/topup" data-act="cart-close">${icon("wallet")} เครดิตไม่พอ — เติมเงิน</a>` :
        html`<button class="btn primary lg block" data-act="cart-pay" ${quote?.error ? "disabled" : ""}>${icon("bolt")} ชำระเงินด้วยเครดิต</button>`}
    </div>` : ""}`);
}

on("cart-open", () => openCart());
on("cart-close", closeCart);
on("cart-inc", (el) => { const i = state.cart.find((x) => x.productId == el.dataset.id); if (i && i.qty < (i.max || 10)) i.qty++; else toast("ถึงจำนวนสูงสุดแล้ว", "info"); store.saveCart(); updateBadge(); refreshCart(); });
on("cart-dec", (el) => { const i = state.cart.find((x) => x.productId == el.dataset.id); if (i) { i.qty--; if (i.qty <= 0) state.cart = state.cart.filter((x) => x !== i); } store.saveCart(); updateBadge(); refreshCart(); });
on("cart-del", (el) => { state.cart = state.cart.filter((x) => x.productId != el.dataset.id); store.saveCart(); updateBadge(); refreshCart(); });
on("cart-coupon", async (f, d) => { coupon = (d.code || "").trim(); await refreshCart(); if (coupon && quote && !quote.error) toast("ใช้โค้ดส่วนลดสำเร็จ", "success"); });
on("cart-login", () => { closeCart(); import("./auth.js").then((m) => m.openAuth("login")); });
on("cart-pay", async (el) => {
  el.disabled = true;
  try {
    const r = await api.post("/checkout", { items: state.cart.map((i) => ({ productId: i.productId, qty: i.qty })), couponCode: coupon || undefined });
    state.cart = []; coupon = ""; store.saveCart(); updateBadge(); closeCart();
    state.user.balance = r.newBalance; window.dispatchEvent(new Event("gh:user"));
    showReceipt(r);
  } catch (e) { fail(e); if (/สต็อก|ไม่มีจำหน่าย/.test(e.message)) refreshCart(); } finally { el.disabled = false; }
});

export function showReceipt(r) {
  const m = modal(html`
    <div class="center-t mb"><div class="feature" style="justify-content:center"><span class="ico" style="background:var(--success-soft);color:var(--success)">${icon("check", 24)}</span></div>
    <h3 class="mt-s">สั่งซื้อสำเร็จ!</h3><p class="muted small">ออเดอร์ ${r.orderCode} · ชำระ ${baht(r.total)} · คงเหลือ ${baht(r.newBalance)}${r.pointsEarned ? ` · ได้รับ ${r.pointsEarned} แต้ม` : ""}</p></div>
    <div class="stack">${r.items.map((it) => html`<div><div class="small bold mb" style="margin-bottom:4px">${it.name}</div>
      <div class="secret"><span>${it.secret}</span><button class="icon-btn" data-act="copy" data-text="${it.secret}" aria-label="คัดลอก">${icon("copy", 16)}</button></div></div>`)}</div>
    <p class="hint mt">รหัสทั้งหมดบันทึกไว้ในหน้า "ประวัติการสั่งซื้อ" ตลอดไป — แนะนำให้เปลี่ยนรหัสผ่านทันที และอัดวิดีโอตอนล็อกอินครั้งแรกเพื่อใช้เคลม</p>
    <div class="row gap end mt"><button class="btn" data-act="dl-receipt">${icon("download")} ดาวน์โหลด .txt</button><a class="btn primary" href="/orders" data-close>ไปที่ประวัติการสั่งซื้อ</a></div>`,
    { title: "ใบเสร็จและรหัสสินค้า", size: "md" });
  m.el.querySelector("[data-act=dl-receipt]").onclick = async () => {
    const { download } = await import("./lib.js");
    download(`${r.orderCode}.txt`, `ออเดอร์ ${r.orderCode}\nยอดชำระ ${r.total} บาท\n\n` + r.items.map((i) => `${i.name}\n${i.secret}`).join("\n\n"));
  };
}
