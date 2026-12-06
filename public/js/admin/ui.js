import { html, raw, icon, esc, modal, toast, fail, on, $, mount } from "../lib.js";

export const field = (label, name, value = "", o = {}) => html`<label class="field ${o.cls || ""}"><span>${label}</span>${
  o.type === "textarea" ? html`<textarea name="${name}" rows="${o.rows || 3}" ${o.required ? "required" : ""} ${o.maxlength ? `maxlength=${o.maxlength}` : ""} placeholder="${o.ph || ""}">${value}</textarea>` :
  o.type === "select" ? html`<select name="${name}">${o.options.map(([v, t]) => html`<option value="${v}" ${String(v) === String(value) ? "selected" : ""}>${t}</option>`)}</select>` :
  o.type === "color" ? html`<input type="color" name="${name}" value="${value}">` :
  html`<input name="${name}" type="${o.type || "text"}" value="${value ?? ""}" ${o.required ? "required" : ""} ${o.min !== undefined ? `min=${o.min}` : ""} ${o.max !== undefined ? `max=${o.max}` : ""} ${o.step ? `step=${o.step}` : ""} placeholder="${o.ph || ""}" ${o.readonly ? "readonly" : ""} ${o.maxlength ? `maxlength=${o.maxlength}` : ""}>`}${o.hint ? html`<small class="hint">${o.hint}</small>` : ""}</label>`;
export const toggle = (label, name, checked, hint = "") => html`<label class="row between gap" style="padding:6px 0;cursor:pointer"><span>${label}${hint ? html`<br><small class="hint">${hint}</small>` : ""}</span><span class="pill-switch"><input type="checkbox" name="${name}" ${checked ? "checked" : ""}><i></i></span></label>`;
export const head = (title, sub = "", actions = "") => html`<div class="row between wrap gap mb"><div><h1 style="font-size:1.5rem">${title}</h1>${sub ? html`<p class="muted small">${sub}</p>` : ""}</div><div class="row gap-s wrap">${actions}</div></div>`;
export const empty = (msg, ic = "box") => html`<div class="empty">${icon(ic, 40)}<p>${msg}</p></div>`;
export const loadingBox = () => html`<div class="loading"><span class="spinner"></span></div>`;
export const formData = (f) => {
  const o = {};
  for (const el of f.elements) {
    if (!el.name) continue;
    if (el.type === "checkbox") o[el.name] = el.checked; else if (el.type === "number") o[el.name] = el.value === "" ? "" : Number(el.value); else o[el.name] = el.value;
  }
  return o;
};
export function table(cols, rows, { empty: emptyMsg = "ไม่มีข้อมูล" } = {}) {
  return html`<div class="table-wrap"><table><thead><tr>${cols.map((c) => html`<th class="${c.cls || ""}">${c.h}</th>`)}</tr></thead><tbody>
    ${rows.length ? rows.map((r) => html`<tr>${cols.map((c) => html`<td class="${c.cls || ""}">${c.f(r)}</td>`)}</tr>`) : html`<tr><td colspan="${cols.length}">${empty(emptyMsg)}</td></tr>`}</tbody></table></div>`;
}
// Generic modal-form helper: opens a modal with `body`, wires a unique submit handler.
let seq = 0;
export function formModal(title, body, onSubmit, { size = "md", submitText = "บันทึก", danger = false } = {}) {
  const key = "fm" + ++seq;
  const m = modal(html`<form class="stack" data-submit="${key}">${body}<div class="row gap end"><button type="button" class="btn" data-close>ยกเลิก</button><button class="btn ${danger ? "danger" : "primary"}">${submitText}</button></div></form>`, { title, size });
  on(key, async (f) => { await onSubmit(formData(f), m, f); });
  return m;
}
export const money = (n) => "฿" + Number(n || 0).toLocaleString("th-TH", { maximumFractionDigits: 2 });
export function tabs(items, cur, act) {
  return html`<div class="tabs mb">${items.map(([k, t, badge]) => html`<button class="tab ${cur === k ? "on" : ""}" data-act="${act}" data-k="${k}">${t}${badge ? html` <span class="badge danger">${badge}</span>` : ""}</button>`)}</div>`;
}
