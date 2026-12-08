// Storefront extras: search suggestions, promo popup, recently viewed.
import { api, state, store, html, baht, $, modal, esc, debounce } from "../lib.js";

// ---- search suggestions (works on any input.nav-search / #shop-q)
let box;
const hideBox = () => { box?.remove(); box = null; };
const suggest = debounce(async (input) => {
  const t = input.value.trim(); if (!t) return hideBox();
  const { items } = await api.get("/suggest?q=" + encodeURIComponent(t)).catch(() => ({ items: [] }));
  hideBox(); if (!items.length) return;
  box = document.createElement("div"); box.className = "suggest";
  box.innerHTML = items.map((p) => `<a href="/product/${p.id}"><img src="${esc(p.image)}" alt=""><span>${esc(p.name)}</span><b>${esc(baht(p.price))}</b></a>`).join("");
  const host = input.closest(".search-box") || input.parentElement; host.style.position = "relative"; host.appendChild(box);
}, 220);
document.addEventListener("input", (e) => { const el = e.target; if (el.matches?.(".nav-search input[type=search], #shop-q")) suggest(el); });
document.addEventListener("click", (e) => { if (!e.target.closest(".suggest") && !e.target.matches(".search-box input")) hideBox(); else if (e.target.closest(".suggest a")) hideBox(); });

// ---- recently viewed
const KEY = "gh_recent";
const readRecent = () => { try { return JSON.parse(store.get(KEY, "[]")) || []; } catch { return []; } };
function remember(id) { const l = [id, ...readRecent().filter((x) => x !== id)].slice(0, 12); store.set(KEY, JSON.stringify(l)); }
async function showRecent(skipId) {
  const ids = readRecent().filter((x) => String(x) !== String(skipId)).slice(0, 6); if (!ids.length) return;
  const r = await Promise.all(ids.map((id) => api.get("/products/" + id).then((d) => d.product).catch(() => null)));
  const list = r.filter(Boolean); if (!list.length || !$("#view") || $("#recent-sec")) return;
  const sec = document.createElement("section"); sec.id = "recent-sec"; sec.className = "container section";
  sec.innerHTML = `<h2 class="mb">ดูล่าสุด</h2><div class="recent-row">${list.map((p) => `<a class="recent-card" href="/product/${p.id}"><img src="${esc(p.image)}" alt="" loading="lazy"><span>${esc(p.name)}</span><b>${esc(baht(p.finalPrice ?? p.price))}</b></a>`).join("")}</div>`;
  $("#view").appendChild(sec);
}

// ---- promo popup (once per version per browser)
function popup() {
  const p = state.boot?.site?.popup; if (!p || !p.enabled || !(p.title || p.body)) return;
  if (store.get("gh_popup_v") === String(p.version)) return;
  const safeLink = /^\/(?!\/)/.test(p.link || "") || /^https:\/\//.test(p.link || "") ? p.link : "";
  const m = modal(html`<div class="promo">${p.image ? html`<img src="${p.image}" alt="">` : ""}<h2>${p.title}</h2><p>${p.body}</p>
    <div class="row gap center">${safeLink ? html`<a class="btn primary" href="${safeLink}" data-close>${p.buttonText || "ดูเลย"}</a>` : ""}<button class="btn ghost" data-close>ปิด</button></div></div>`, { title: "" });
  store.set("gh_popup_v", String(p.version)); return m;
}
let popped = false;
window.addEventListener("gh:route", (e) => {
  const { path, params } = e.detail; hideBox();
  if (/^\/product\/\d+/.test(path)) { remember(Number(params.id)); showRecent(params.id); }
  else if (path === "/") { showRecent(); if (!popped && document.getElementById("view")) { popped = true; setTimeout(popup, 900); } }
});
