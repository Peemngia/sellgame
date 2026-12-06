import { api, state, html, icon, mount, $, $$, onMany, toast, fail, confirmBox, readImage, debounce, baht, num, dt, toLocalInput, esc } from "../lib.js";
import { head, field, toggle, empty, table, formModal, formData, money, tabs } from "./ui.js";

let mode = "products", prods = [], cats = [], q = "";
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
  mount($("#aview"), html`${head("สินค้าและสต็อก", `${prods.length} รายการ`, html`<input id="pq" data-input="p-search" placeholder="ค้นหาสินค้า" value="${q}" style="width:200px"><button class="btn primary" data-act="p-new">${icon("plus", 16)} เพิ่มสินค้า</button>`)}
    <div class="card">${table([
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
    ${field("หมวดหมู่", "categoryId", p.categoryId || "", { type: "select", options: [["", "— ไม่ระบุ —"], ...cats.map((c) => [c.id, c.name])] })}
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
  mount($("#aview"), html`${head("หมวดหมู่สินค้า", "", html`<button class="btn primary" data-act="c-new">${icon("plus", 16)} เพิ่มหมวดหมู่</button>`)}
    <div class="card">${table([{ h: "ชื่อ", f: (c) => html`<b>${c.name}</b><div class="xs muted">${c.description || ""}</div>` }, { h: "ลำดับ", cls: "num", f: (c) => c.sort }, { h: "สถานะ", f: (c) => html`<span class="badge ${c.active ? "success" : ""}">${c.active ? "แสดง" : "ซ่อน"}</span>` }, { h: "", f: (c) => html`<div class="row gap-s"><button class="btn sm" data-act="c-edit" data-id="${c.id}">${icon("edit", 14)}</button><button class="btn sm danger" data-act="c-del" data-id="${c.id}">${icon("trash", 14)}</button></div>` }], cats)}</div>`);
}
const catForm = (c = {}) => html`${field("ชื่อหมวดหมู่", "name", c.name, { required: true })}${field("คำอธิบาย", "description", c.description || "")}${field("รูป (URL)", "image", c.image || "")}${field("ลำดับ", "sort", c.sort ?? 0, { type: "number" })}<div class="row gap">${toggle("แสดง", "active", c.active ?? true)}${toggle("แนะนำ", "featured", c.featured ?? false)}</div>`;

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
  "c-new": () => formModal("เพิ่มหมวดหมู่", catForm(), async (d, m) => { await api.post("/admin/categories", d); m.close(); render("categories"); }),
  "c-edit": (el) => { const c = cats.find((x) => x.id === +el.dataset.id); formModal("แก้ไขหมวดหมู่", catForm(c), async (d, m) => { await api.put("/admin/categories/" + c.id, d); m.close(); render("categories"); }); },
  "c-del": async (el) => { if (!(await confirmBox("ลบหมวดหมู่นี้? (สินค้าจะไม่ถูกลบ)", { danger: true }))) return; await api.del("/admin/categories/" + el.dataset.id); render("categories"); },
});
