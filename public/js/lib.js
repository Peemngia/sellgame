import { ICONS } from "./icons.js";

// ---------- safe templating: interpolations are HTML-escaped unless wrapped by html`` / raw() ----------
export class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s));
const MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => MAP[c]);
const render = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(render).join("") : v == null || v === false ? "" : esc(v));
export function html(strings, ...vals) {
  let out = "";
  strings.forEach((s, i) => { out += s; if (i < vals.length) out += render(vals[i]); });
  return new Raw(out);
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const mount = (el, tpl) => { el.innerHTML = tpl instanceof Raw ? tpl.s : String(tpl); };

export const icon = (name, size = 18, cls = "") =>
  raw(`<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${ICONS[name] || ICONS.info}"/></svg>`);

// ---------- formatting ----------
export const baht = (n, d = 2) => "฿" + Number(n || 0).toLocaleString("th-TH", { minimumFractionDigits: 0, maximumFractionDigits: d });
export const num = (n) => Number(n || 0).toLocaleString("th-TH");
const parseDate = (s) => (s ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : String(s).replace(" ", "T") + "Z") : null);
export const dt = (s) => { const d = parseDate(s); return d ? d.toLocaleString("th-TH", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-"; };
export const dOnly = (s) => { const d = parseDate(s); return d ? d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" }) : "-"; };
export const ago = (s) => {
  const d = parseDate(s); if (!d) return "-";
  const m = Math.floor((Date.now() - d.getTime()) / 60000);
  if (m < 1) return "เมื่อสักครู่"; if (m < 60) return `${m} นาทีที่แล้ว`;
  if (m < 1440) return `${Math.floor(m / 60)} ชม.ที่แล้ว`; return `${Math.floor(m / 1440)} วันที่แล้ว`;
};
export const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const toLocalInput = (iso) => { if (!iso) return ""; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

// ---------- state ----------
export const state = {
  token: (() => { try { return localStorage.getItem("gh_token") || ""; } catch { return ""; } })(),
  user: null, boot: null, unread: 0,
  cart: (() => { try { return JSON.parse(localStorage.getItem("gh_cart") || "[]"); } catch { return []; } })(),
};
export const store = {
  setToken(t) { state.token = t || ""; try { t ? localStorage.setItem("gh_token", t) : localStorage.removeItem("gh_token"); } catch {} },
  saveCart() { try { localStorage.setItem("gh_cart", JSON.stringify(state.cart)); } catch {} },
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

// ---------- API ----------
export class ApiError extends Error { constructor(m, status, data) { super(m); this.status = status; this.data = data; } }
export async function api(path, { method = "GET", body, raw: rawResp } = {}) {
  const r = await fetch("/api" + path, {
    method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(state.token ? { Authorization: "Bearer " + state.token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (rawResp) { if (!r.ok) throw new ApiError("ดาวน์โหลดไม่สำเร็จ", r.status); return r; }
  let data = {}; try { data = await r.json(); } catch {}
  if (!r.ok) {
    if (r.status === 401 && state.token) { store.setToken(""); state.user = null; window.dispatchEvent(new Event("gh:logout")); }
    throw new ApiError(data.error || "เกิดข้อผิดพลาด (" + r.status + ")", r.status, data);
  }
  return data;
}
api.get = (p) => api(p);
api.post = (p, body = {}) => api(p, { method: "POST", body });
api.put = (p, body = {}) => api(p, { method: "PUT", body });
api.del = (p) => api(p, { method: "DELETE" });

// ---------- toast / modal / confirm ----------
export function toast(msg, type = "info", ms = 3200) {
  let box = $("#toasts");
  if (!box) { box = document.createElement("div"); box.id = "toasts"; box.setAttribute("role", "status"); box.setAttribute("aria-live", "polite"); document.body.appendChild(box); }
  const el = document.createElement("div");
  el.className = "toast " + type;
  el.innerHTML = `<span class="toast-ic">${icon(type === "error" ? "alert" : type === "success" ? "check" : type === "gift" ? "gift" : "info", 16).s}</span><span></span>`;
  el.lastChild.textContent = msg;
  box.appendChild(el);
  requestAnimationFrame(() => el.classList.add("in"));
  setTimeout(() => { el.classList.remove("in"); setTimeout(() => el.remove(), 250); }, ms);
}
export const fail = (e) => toast(e?.message || String(e), "error", 4500);

let modalSeq = 0;
export function modal(content, { title = "", size = "md", onClose, closable = true } = {}) {
  const id = "m" + ++modalSeq;
  const wrap = document.createElement("div");
  wrap.className = "modal-wrap"; wrap.dataset.modal = id;
  wrap.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true" ${title ? `aria-label="${esc(title)}"` : ""}>
    ${title || closable ? `<div class="modal-head"><h3>${esc(title)}</h3>${closable ? `<button class="icon-btn" data-close aria-label="ปิด">${icon("x").s}</button>` : ""}</div>` : ""}
    <div class="modal-body"></div></div>`;
  const body = wrap.querySelector(".modal-body");
  const close = (v) => { wrap.classList.remove("in"); setTimeout(() => wrap.remove(), 180); document.body.classList.toggle("no-scroll", !!document.querySelector(".modal-wrap:not([data-modal='" + id + "'])")); onClose && onClose(v); };
  const set = (c) => { body.innerHTML = c instanceof Raw ? c.s : String(c); };
  set(content);
  wrap.addEventListener("mousedown", (e) => { if (closable && e.target === wrap) close(); });
  wrap.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) close(); });
  const onKey = (e) => { if (e.key === "Escape" && closable && wrap.isConnected && wrap === [...document.querySelectorAll(".modal-wrap")].pop()) { close(); } };
  document.addEventListener("keydown", onKey);
  document.body.appendChild(wrap); document.body.classList.add("no-scroll");
  requestAnimationFrame(() => wrap.classList.add("in"));
  const first = wrap.querySelector("input,textarea,select"); if (first && !first.matches("[type=hidden]")) setTimeout(() => first.focus(), 60);
  return { el: wrap, body, close, set };
}
export function confirmBox(message, { title = "ยืนยันการทำรายการ", okText = "ยืนยัน", danger = false } = {}) {
  return new Promise((resolve) => {
    let result = false;
    const m = modal(html`<p class="muted" style="white-space:pre-line">${message}</p>
      <div class="row gap end mt"><button class="btn" data-close>ยกเลิก</button><button class="btn ${danger ? "danger" : "primary"}" data-ok>${okText}</button></div>`,
      { title, size: "sm", onClose: () => resolve(result) });
    m.el.querySelector("[data-ok]").addEventListener("click", () => { result = true; m.close(); });
  });
}
export function promptBox(label, { title = "กรอกข้อมูล", value = "", type = "text", okText = "ตกลง", textarea = false } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const m = modal(html`<form class="stack"><label class="field"><span>${label}</span>
      ${textarea ? html`<textarea name="v" rows="4">${value}</textarea>` : html`<input name="v" type="${type}" value="${value}">`}</label>
      <div class="row gap end"><button type="button" class="btn" data-close>ยกเลิก</button><button class="btn primary">${okText}</button></div></form>`,
      { title, size: "sm", onClose: () => resolve(result) });
    m.el.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); result = new FormData(e.target).get("v"); m.close(); });
  });
}

// ---------- event delegation ----------
const acts = {};
export const on = (name, fn) => { acts[name] = fn; };
export const onMany = (obj) => Object.assign(acts, obj);
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const fn = acts[el.dataset.act];
  if (fn) { if (el.tagName === "A" && el.getAttribute("href") === "#") e.preventDefault(); Promise.resolve(fn(el, e)).catch(fail); }
});
document.addEventListener("submit", (e) => {
  const f = e.target.closest("[data-submit]");
  if (!f) return;
  e.preventDefault();
  const fn = acts[f.dataset.submit];
  const btn = f.querySelector("button:not([type=button])");
  if (btn) btn.disabled = true;
  Promise.resolve(fn && fn(f, Object.fromEntries(new FormData(f)), e)).catch(fail).finally(() => { if (btn) btn.disabled = false; });
});
for (const t of ["input", "change"]) document.addEventListener(t, (e) => {
  const el = e.target.closest(`[data-${t}]`);
  if (el) { const fn = acts[el.dataset[t]]; fn && Promise.resolve(fn(el, e)).catch(fail); }
});

export async function copy(text, msg = "คัดลอกแล้ว") {
  try { await navigator.clipboard.writeText(text); }
  catch { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch {} t.remove(); }
  toast(msg, "success", 1800);
}
export function download(name, text, mime = "text/plain") {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: mime + ";charset=utf-8" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function readImage(file, { max = 1400, quality = 0.85 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error("กรุณาเลือกไฟล์รูปภาพ"));
    const fr = new FileReader();
    fr.onerror = () => reject(new Error("อ่านไฟล์ไม่สำเร็จ"));
    fr.onload = () => {
      if (file.type === "image/gif" || file.size < 350 * 1024) return resolve(fr.result);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas"); c.width = img.width * s; c.height = img.height * s;
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => reject(new Error("ไฟล์รูปไม่ถูกต้อง"));
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

export const stars = (n, size = 14) => raw(`<span class="stars" aria-label="${n} ดาว">${[1, 2, 3, 4, 5].map((i) => icon(i <= Math.round(n) ? "star" : "star0", size).s).join("")}</span>`);
export const statusBadge = (s) => {
  const m = { completed: ["success", "สำเร็จ"], approved: ["success", "อนุมัติ"], pending: ["warn", "รอตรวจสอบ"], rejected: ["danger", "ปฏิเสธ"], refunded: ["danger", "คืนเงินแล้ว"], partial: ["warn", "คืนบางส่วน"], open: ["warn", "เปิดอยู่"], answered: ["info", "ตอบแล้ว"], closed: ["muted", "ปิดแล้ว"] };
  const [c, t] = m[s] || ["muted", s];
  return html`<span class="badge ${c}">${t}</span>`;
};

on("copy", (el) => copy(el.dataset.text || ""));
