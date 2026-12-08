import { api, state, html, icon, mount, $, $$, onMany, toast, fail, confirmBox, readImage, debounce, baht, num, dt, toLocalInput, esc } from "../lib.js";
import { head, field, toggle, empty, table, formModal, formData, money, tabs } from "./ui.js";

let mode = "products", prods = [], cats = [], q = "";
const sel = new Set();
const catLabel = (c) => (c.parent_id ? "　└ " : "") + c.name;
const catOptions = () => { const tops = cats.filter((c) => !c.parent_id); return tops.flatMap((t) => [t, ...cats.filter((c) => c.parent_id === t.id)]).concat(cats.filter((c) => c.parent_id && !tops.some((t) => t.id === c.parent_id))); };
export async function render(key) {
  mode = key;
  cats = (await api.get("/admin/categories")).items;
  if (key === "categories") return drawCats();
  await load();
}
async function load() {
  prods = (await api.get("/admin/products?q=" + encodeURIComponent(q))).products;
  drawProducts();
}
const catName = (id) => cats.find((c) => c.id === id)?.name || "-";
function drawProducts() {
  const keep = $("#pq") && document.activeElement === $("#pq");
  mount($("#aview"), html`${head("สินค้าและสต็อก", `${prods.length} รายการ`, html`<input id="pq" data-input="p-search" placeholder="ค้นหาสินค้า" value="${q}" style="width:200px"><button class="btn" data-act="p-import">${icon("upload", 16)} นำเข้า CSV</button><button class="btn primary" data-act="p-new">${icon("plus", 16)} เพิ่มสินค้า</button>`)}
    ${bulkBar()}<div class="card">${table([
      { h: html`<input type="checkbox" data-change="p-selall" ${prods.length && prods.every((p) => sel.has(p.id)) ? "checked" : ""} aria-label="เลือกทั้งหมด">`, f: (p) => html`<input type="checkbox" data-change="p-sel" data-id="${p.id}" ${sel.has(p.id) ? "checked" : ""} aria-label="เลือก">` },
      { h: "สินค้า", f: (p) => html`<div class="row gap-s">${p.image ? html`<img src="${p.image}" alt="" style="width:40px;height:40px;border-radius:8px;object-fit:cover">` : ""}<div><b>${p.name}</b><div class="xs muted">${catName(p.categoryId)}${p.featured ? " · ⭐แนะนำ" : ""}</div></div></div>` },
      { h: "ราคา", cls: "num", f: (p) => p.salePrice ? html`<s class="muted">${money(p.price)}</s> <b>${money(p.salePrice)}</b>` : money(p.price) },
      { h: "ต้นทุน", cls: "num", f: (p) => money(p.cost) },
      { h: "สต็อก", cls: "num", f: (p) => html`<span class="badge ${p.stock === 0 ? "danger" : p.stock <= p.lowStock ? "warn" : "success"}">${p.stock}</span>` },
      { h: "ขายแล้ว", cls: "num", f: (p) => num(p.sold) },
      { h: "สถานะ", f: (p) => html`<span class="badge ${p.active ? "success" : ""}">${p.active ? "เปิดขาย" : "ซ่อน"}</span>` },
      { h: "", f: (p) => html`<div class="row gap-s"><button class="btn sm" data-act="p-stock" data-id="${p.id}">${icon("db", 14)} สต็อก</button><button class="btn sm" data-act="p-edit" data-id="${p.id}">${icon("edit", 14)}</button><button class="btn sm" data-act="p-dup" data-id="${p.id}" title="คัดลอก">${icon("copy", 14)}</button>${state.user.role === "admin" ? html`<button class="btn sm danger" data-act="p-del" data-id="${p.id}">${icon("trash", 14)}</button>` : ""}</div>` },
    ], prods, { empty: "ยังไม่มีสินค้า" })}</div>`);
  if (keep) { const i = $("#pq"); i.focus(); i.setSelectionRange(q.length, q.length); }
}
function productForm(p = {}) {
  return html`<div class="grid g2">${field("ชื่อสินค้า", "name", p.name, { required: true, cls: "span2" })}
    ${field("หมวดหมู่", "categoryId", p.categoryId || "", { type: "select", options: [["", "— ไม่ระบุ —"], ...catOptions().map((c) => [c.id, catLabel(c)])] })}
    ${field("ราคาขาย (฿)", "price", p.price ?? "", { type: "number", required: true, step: "0.01", min: 0 })}
    ${field("ต้นทุน (฿)", "cost", p.cost ?? 0, { type: "number", step: "0.01", min: 0 })}
    ${field("ราคาโปรโมชั่น (฿)", "salePrice", p.salePrice || "", { type: "number", step: "0.01", min: 0, ph: "เว้นว่าง = ไม่ลด" })}
    ${field("โปรหมดเวลา", "saleEndsAt", toLocalInput(p.saleEndsAt), { type: "datetime-local" })}
    ${field("แจ้งเตือนสต็อกต่ำกว่า", "lowStock", p.lowStock ?? 3, { type: "number", min: 0 })}
    ${field("ซื้อได้สูงสุด/ครั้ง", "maxQty", p.maxQty ?? 10, { type: "number", min: 1 })}
    ${field("รับประกัน (ชั่วโมง)", "warrantyHours", p.warrantyHours ?? 24, { type: "number", min: 0 })}
    ${field("แท็ก (คั่นด้วย ,)", "tags", p.tags || "")}
    <div class="span2 stack-s"><label class="field"><span>รูปสินค้า (URL หรืออัปโหลด)</span><div class="row gap-s"><input name="image" value="${p.image || ""}" id="pimg"><label class="btn">อัปโหลด<input type="file" accept="image/*" data-change="p-upload" hidden></label></div></label></div>
    <div class="span2"><label class="field"><span class="row between"><span>คำอธิบายสั้น</span><button type="button" class="btn sm soft" data-act="p-ai" data-kind="product_description">${icon("robot", 14)} AI ช่วยเขียน</button></span><textarea name="description" rows="2" maxlength="2000">${p.description || ""}</textarea></label></div>
    <div class="span2">${field("รายละเอียด/วิธีใช้", "details", p.details || "", { type: "textarea", rows: 3 })}</div>
    <div class="span2 row gap wrap">${toggle("เปิดขาย", "active", p.active ?? true)}${toggle("สินค้าแนะนำ", "featured", p.featured ?? false)}</div></div>`;
}
const cleanProduct = (d) => ({ ...d, tags: d.tags, salePrice: d.salePrice === "" ? 0 : d.salePrice, saleEndsAt: d.saleEndsAt || "", categoryId: d.categoryId || 0 });
async function stockModal(id) {
  const p = prods.find((x) => x.id === id);
  const r = await api.get(`/admin/products/${id}/stock`);
  const m = formModal(`สต็อก: ${p.name}`, html`<p class="small muted">คงเหลือ ${p.stock} · เพิ่มได้ทีละหลายรายการ (1 บรรทัด = 1 รหัส เช่น <code>email:password</code>) ระบบตรวจรหัสซ้ำให้อัตโนมัติ</p>
    <textarea name="text" rows="6" placeholder="user1@mail.com:pass1&#10;user2@mail.com:pass2"></textarea>
    <details><summary class="small">รายการที่ยังไม่ขาย (${r.items.length}${r.items.length >= 500 ? "+" : ""})</summary><div style="max-height:220px;overflow:auto" class="stack-s mt-s">${r.items.map((s) => html`<div class="row between small"><code style="word-break:break-all">${s.secret}</code><button type="button" class="btn sm danger" data-act="s-del" data-id="${s.id}">${icon("trash", 12)}</button></div>`)}</div></details>
    ${state.user.role === "admin" && r.items.length ? html`<button type="button" class="btn sm danger" data-act="s-clear" data-id="${id}">ล้างสต็อกที่ยังไม่ขายทั้งหมด</button>` : ""}`,
    async (d, mm) => { if (!d.text.trim()) return toast("กรอกรหัสก่อน", "error"); const x = await api.post(`/admin/products/${id}/stock`, { text: d.text }); toast(`เพิ่ม ${x.added ?? 0} รายการ${x.duplicates ? ` · ซ้ำ ${x.duplicates}` : ""}${x.invalid ? ` · ไม่ถูกต้อง ${x.invalid}` : ""}`, "success"); mm.close(); load(); }, { size: "lg", submitText: "เพิ่มสต็อก" });
}
function drawCats() {
  const tops = cats.filter((c) => !c.parent_id), rows = tops.flatMap((t) => [t, ...cats.filter((c) => c.parent_id === t.id)]);
  const total = cats.reduce((a, c) => a + (c.productCount || 0), 0);
  mount($("#aview"), html`${head("หมวดหมู่สินค้า", `${tops.length} หมวดหลัก · ${cats.length - tops.length} หมวดย่อย · ${total} สินค้า`, html`<button class="btn" data-act="c-new-sub">${icon("plus", 16)} หมวดย่อย</button><button class="btn primary" data-act="c-new">${icon("plus", 16)} หมวดหลัก</button>`)}
    <div class="card">${table([
      { h: "หมวดหมู่", f: (c) => html`<div class="row gap-s" style="padding-left:${c.parent_id ? 28 : 0}px">${c.parent_id ? icon("right", 14) : icon(c.icon || "tag", 16)}<div><b>${c.name}</b><div class="xs muted">${c.description || ""}</div></div></div>` },
      { h: "สินค้า", cls: "num", f: (c) => html`<a href="/admin/products" class="badge">${c.productCount || 0}</a>` },
      { h: "ลำดับ", f: (c) => html`<div class="row gap-s"><button class="btn sm" data-act="c-move" data-id="${c.id}" data-d="-1" aria-label="เลื่อนขึ้น">${icon("up", 14)}</button><button class="btn sm" data-act="c-move" data-id="${c.id}" data-d="1" aria-label="เลื่อนลง">${icon("down", 14)}</button></div>` },
      { h: "สถานะ", f: (c) => html`<span class="badge ${c.active ? "success" : ""}">${c.active ? "แสดง" : "ซ่อน"}</span>` },
      { h: "", f: (c) => html`<div class="row gap-s"><button class="btn sm" data-act="c-edit" data-id="${c.id}">${icon("edit", 14)}</button><button class="btn sm danger" data-act="c-del" data-id="${c.id}">${icon("trash", 14)}</button></div>` }], rows, { empty: "ยังไม่มีหมวดหมู่" })}</div>`);
}
const ICON_OPTS = ["tag", "cube", "gift", "zap", "fire", "crown", "trophy", "rocket", "dice", "bolt", "shield", "star", "heart", "key", "coin", "target", "wand", "flag"];
const catForm = (c = {}, forceSub = false) => html`${field("ชื่อหมวดหมู่", "name", c.name, { required: true })}${field("คำอธิบาย", "description", c.description || "")}
  <div class="grid g2">${field("เป็นหมวดย่อยของ", "parent_id", c.parent_id || "", { type: "select", options: [forceSub ? ["", "— เลือกหมวดหลัก —"] : ["", "— ไม่มี (หมวดหลัก) —"], ...cats.filter((x) => !x.parent_id && x.id !== c.id).map((x) => [x.id, x.name])] })}${field("ไอคอน", "icon", c.icon || "", { type: "select", options: [["", "— ไม่มี —"], ...ICON_OPTS.map((i) => [i, i])] })}</div>
  ${field("รูป (URL)", "image", c.image || "")}${field("ลำดับ", "sort", c.sort ?? 0, { type: "number" })}<div class="row gap">${toggle("แสดง", "active", c.active ?? true)}${toggle("แนะนำ", "featured", c.featured ?? false)}</div>`;

// ---------- bulk actions ----------
function bulkBar() {
  if (!sel.size) return "";
  return html`<div class="card row gap wrap bulkbar" style="position:sticky;top:8px;z-index:5;align-items:center"><b>เลือกแล้ว ${sel.size} รายการ</b>
    <select data-change="p-bulk" aria-label="ทำกับสินค้าที่เลือก"><option value="">— เลือกคำสั่ง —</option><option value="activate">เปิดขาย</option><option value="deactivate">ซ่อน/ปิดขาย</option><option value="feature">ตั้งเป็นสินค้าแนะนำ</option><option value="unfeature">เลิกแนะนำ</option><option value="category">ย้ายหมวดหมู่…</option><option value="price_percent">ปรับราคา ±% …</option><option value="sale_percent">ลดราคา % …</option><option value="clear_sale">ยกเลิกโปรโมชั่น</option>${state.user.role === "admin" ? html`<option value="delete">ลบ</option>` : ""}</select>
    <button class="btn sm" data-act="p-selclear">ล้างการเลือก</button></div>`;
}
async function runBulk(action, value) {
  const r = await api.post("/admin/products/bulk", { ids: [...sel], action, value }); toast(`อัปเดต ${r.changed} รายการ`, "success"); sel.clear(); await render("products");
}

onMany({
  "p-search": debounce((el) => { q = el.value; load(); }, 300),
  "p-new": () => formModal("เพิ่มสินค้า", productForm(), async (d, m) => { await api.post("/admin/products", cleanProduct(d)); toast("เพิ่มสินค้าแล้ว", "success"); m.close(); load(); }, { size: "lg" }),
  "p-edit": (el) => { const p = prods.find((x) => x.id === +el.dataset.id); formModal("แก้ไขสินค้า", productForm(p), async (d, m) => { await api.put("/admin/products/" + p.id, cleanProduct(d)); toast("บันทึกแล้ว", "success"); m.close(); load(); }, { size: "lg" }); },
  "p-dup": async (el) => { await api.post(`/admin/products/${el.dataset.id}/duplicate`, {}); toast("คัดลอกแล้ว (ซ่อนไว้ก่อน)", "success"); load(); },
  "p-del": async (el) => { const p = prods.find((x) => x.id === +el.dataset.id); if (!(await confirmBox(`ลบสินค้า “${p.name}” และสต็อกที่ยังไม่ขาย?`, { danger: true, okText: "ลบ" }))) return; await api.del("/admin/products/" + p.id); toast("ลบแล้ว", "success"); load(); },
  "p-stock": (el) => stockModal(+el.dataset.id),
  "s-del": async (el) => { await api.del("/admin/stock/" + el.dataset.id); el.closest(".row").remove(); toast("ลบแล้ว"); },
  "s-clear": async (el) => { if (!(await confirmBox("ล้างสต็อกที่ยังไม่ขายทั้งหมดของสินค้านี้?", { danger: true }))) return; await api.del(`/admin/products/${el.dataset.id}/stock`); toast("ล้างแล้ว", "success"); el.closest(".modal-wrap").querySelector("[data-close]").click(); load(); },
  "p-upload": async (el) => { const f = el.files[0]; if (!f) return; const image = await readImage(f); const r = await api.post("/admin/upload", { image }); $("#pimg").value = r.url; toast("อัปโหลดแล้ว", "success"); },
  "p-ai": async (el) => {
    const f = el.closest("form"), d = formData(f); if (!d.name) return toast("ใส่ชื่อสินค้าก่อน", "error");
    el.disabled = true;
    try { const r = await api.post("/admin/ai/generate", { kind: el.dataset.kind, context: { name: d.name, price: d.price, category: catName(+d.categoryId) } }); f.description.value = r.text; toast(r.engine === "llm" ? "AI เขียนให้แล้ว" : "สร้างจากเทมเพลต (ตั้งค่า AI เพื่อคุณภาพที่ดีขึ้น)", "success"); } finally { el.disabled = false; }
  },
  "c-new": () => formModal("เพิ่มหมวดหมู่หลัก", catForm(), async (d, m) => { await api.post("/admin/categories", d); m.close(); render("categories"); }),
  "c-new-sub": () => { if (!cats.some((c) => !c.parent_id)) return toast("สร้างหมวดหลักก่อน", "error"); formModal("เพิ่มหมวดย่อย", catForm({}, true), async (d, m) => { if (!d.parent_id) return toast("เลือกหมวดหลัก", "error"); await api.post("/admin/categories", d); m.close(); render("categories"); }); },
  "c-move": async (el) => { const c = cats.find((x) => x.id === +el.dataset.id), d = +el.dataset.d; const sibs = cats.filter((x) => (x.parent_id || 0) === (c.parent_id || 0)).sort((a, b) => a.sort - b.sort || a.id - b.id); const i = sibs.indexOf(c), j = i + d; if (j < 0 || j >= sibs.length) return; sibs.splice(j, 0, sibs.splice(i, 1)[0]); await Promise.all(sibs.map((x, k) => api.put("/admin/categories/" + x.id, { sort: k }))); render("categories"); },
  "p-sel": (el) => { el.checked ? sel.add(+el.dataset.id) : sel.delete(+el.dataset.id); drawProducts(); },
  "p-selall": (el) => { prods.forEach((p) => (el.checked ? sel.add(p.id) : sel.delete(p.id))); drawProducts(); },
  "p-selclear": () => { sel.clear(); drawProducts(); },
  "p-bulk": async (el) => {
    const a = el.value; el.value = ""; if (!a) return;
    if (a === "category") return formModal("ย้ายไปหมวดหมู่", field("หมวดหมู่", "v", "", { type: "select", options: [["0", "— ไม่ระบุ —"], ...catOptions().map((c) => [c.id, catLabel(c)])] }), async (d, m) => { m.close(); await runBulk("category", d.v); });
    if (a === "price_percent" || a === "sale_percent") return formModal(a === "sale_percent" ? "ลดราคา (%)" : "ปรับราคา (+ขึ้น / −ลด %)", field("เปอร์เซ็นต์", "v", "", { type: "number", step: "0.1", required: true }), async (d, m) => { m.close(); await runBulk(a, d.v); });
    if (!(await confirmBox(`ทำรายการกับ ${sel.size} สินค้า?`, { danger: a === "delete" }))) return;
    await runBulk(a);
  },
  "p-import": () => formModal("นำเข้าสินค้าจาก CSV", html`<p class="hint">คอลัมน์: <code>ชื่อ, ราคา, ต้นทุน, หมวดหมู่, คำอธิบาย, สต็อก</code> (หรือ name, price, cost, category, description, stock) · สต็อกหลายชิ้นคั่นด้วย <code>|</code> · ชื่อซ้ำ = อัปเดต · หมวดใหม่ถูกสร้างให้อัตโนมัติ</p>
    <label class="field"><span>ไฟล์ CSV (ไม่บังคับ)</span><input type="file" accept=".csv,text/csv,text/plain" data-change="p-csvfile"></label>${field("หรือวางเนื้อหา", "csv", "ชื่อ,ราคา,ต้นทุน,หมวดหมู่,คำอธิบาย,สต็อก\nRoblox 100 Robux,35,28,Roblox,ส่งอัตโนมัติ,AAA-111|BBB-222", { type: "textarea", rows: 8, required: true })}`,
    async (d, m) => { const r = await api.post("/admin/products/import", { csv: d.csv }); toast(`สร้าง ${r.created} · อัปเดต ${r.updated}${r.errors?.length ? ` · ผิดพลาด ${r.errors.length}` : ""}`, r.errors?.length ? "info" : "success", 6000); m.close(); render("products"); }, { size: "lg", submitText: "นำเข้า" }),
  "p-csvfile": async (el) => { const f = el.files[0]; if (!f) return; $("[name=csv]", el.closest("form")).value = await f.text(); },

  "c-edit": (el) => { const c = cats.find((x) => x.id === +el.dataset.id); formModal("แก้ไขหมวดหมู่", catForm(c), async (d, m) => { await api.put("/admin/categories/" + c.id, d); m.close(); render("categories"); }); },
  "c-del": async (el) => { if (!(await confirmBox("ลบหมวดหมู่นี้? (สินค้าจะไม่ถูกลบ)", { danger: true }))) return; await api.del("/admin/categories/" + el.dataset.id); render("categories"); },
});
