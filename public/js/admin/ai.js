import { api, state, html, icon, mount, $, $$, on, onMany, toast, fail, confirmBox, store, ago, esc } from "../lib.js";
import { head, field, toggle, tabs, loadingBox, formData } from "./ui.js";

let tab = "chat", cfg = null, hist = null, busy = false, tools = null, models = [];
const QUICK = [
  ["วิเคราะห์ยอดขาย 7 วัน", "chart"], ["แสดงเติมเงินรอตรวจ", "wallet"], ["สต็อกใกล้หมด", "alert"], ["ตั๋วที่ยังเปิด", "chat"],
  ["สร้างโค้ดส่วนลด 15% ชื่อ SAVE15 50 สิทธิ์ หมดอายุ 7 วัน", "ticket"], ["สร้างกิ๊ฟโค้ด 50 บาท 5 โค้ด", "gift"], ["ลูกค้าดีเด่น", "users"], ["รีวิวล่าสุด", "star"],
];

const LIBRARY = [
  ["📊 วิเคราะห์", [["สรุปเช้า", "สรุปเช้า"], ["ยอดขายแยกหมวด 30 วัน", "ยอดขายแยกตามหมวด 30 วัน"], ["สินค้าทำกำไรสูงสุด", "สินค้าทำกำไรสูงสุด 30 วัน"], ["ช่วงเวลาที่ขายดี", "ช่วงเวลาที่ขายดี"], ["แบ่งกลุ่มลูกค้า", "แบ่งกลุ่มลูกค้า"], ["ลูกค้าที่หายไป", "ลูกค้าที่ไม่ซื้อมา 30 วัน"], ["สินค้าขายไม่ออก", "สินค้าขายไม่ออก 30 วัน"], ["ควรเติมสต็อก", "สินค้าที่ควรเติมสต็อก"], ["กำไรต่ำ/ขาดทุน", "สินค้ากำไรต่ำ"], ["สรุปคืนเงิน", "สรุปคืนเงิน 30 วัน"], ["สถิติคูปอง", "สถิติคูปอง 30 วัน"], ["สถิติสุ่มรางวัล", "สถิติสุ่มรางวัล 30 วัน"]]],
  ["📦 สินค้า/หมวดหมู่", [["โครงสร้างหมวด", "โครงสร้างหมวดหมู่"], ["สต็อกใกล้หมด", "สต็อกใกล้หมด"], ["ลดราคาทั้งหมวด 10% นาน 24 ชม.", "ลดราคา 10% ทั้งหมวด Roblox นาน 24 ชม."], ["ยกเลิกโปรทั้งหมด", "ยกเลิกโปรโมชั่นทั้งหมด"], ["เติมคำอธิบายที่ว่าง", "เติมคำอธิบายสินค้าที่ยังว่าง"], ["สร้างหมวดย่อย", "สร้างหมวดย่อย การ์ด ใน หมวด โค้ดเกม"], ["ย้ายสินค้าทั้งหมวด", "ย้ายสินค้าทั้งหมวด A ไป B"]]],
  ["💳 การเงิน/ลูกค้า", [["เติมเงินรอตรวจ", "แสดงเติมเงินรอตรวจ"], ["อนุมัติสลิปความเสี่ยงต่ำ", "อนุมัติสลิปทั้งหมด ความเสี่ยงไม่เกิน 20"], ["อันดับชวนเพื่อน", "อันดับชวนเพื่อน"], ["ระดับสมาชิก/เครดิตค้าง", "สรุประดับสมาชิก"], ["รีวิวคะแนนต่ำ", "รีวิวแย่ๆ"], ["งานค้างทั้งหมด", "สรุปงานค้าง"]]],
  ["⚙️ ตั้งค่า/ระบบ", [["ตรวจความปลอดภัย", "ตรวจความปลอดภัย"], ["สุขภาพระบบ", "สุขภาพระบบ"], ["สำรองข้อมูลตอนนี้", "สำรองข้อมูลตอนนี้"], ["เปิดป๊อปอัป", "ตั้งป๊อปอัป: ลด 10% ทุกสินค้าวันนี้เท่านั้น"], ["ปิดป๊อปอัป", "ปิดป๊อปอัป"], ["ปิดระบบสุ่ม", "ปิดระบบสุ่ม"]]],
];
export async function render() {
  [cfg, hist] = await Promise.all([api.get("/admin/ai/config"), api.get("/admin/ai/history")]);
  draw();
  const p = store.get("gh_ai_prompt");
  if (p) { store.del?.("gh_ai_prompt"); try { sessionStorage.removeItem("gh_ai_prompt"); localStorage.removeItem("gh_ai_prompt"); } catch {} send(p); }
}
function draw() {
  mount($("#aview"), html`${head("AI Command Center", cfg.ready ? `เชื่อมต่อ ${cfg.provider} · ${cfg.model}` : "โหมดภาษาไทยในตัว (ยังไม่ต้องใช้ API Key) — ตั้งค่า AI เพื่อปลดล็อกความสามารถเต็มรูปแบบ",
    html`<span class="badge ${cfg.ready ? "success" : "warn"}">${cfg.ready ? "LLM พร้อมใช้งาน" : "Local mode"}</span>`)}
    ${tabs([["chat", "สั่งงาน"], ["settings", "ตั้งค่า AI"], ["tools", "ความสามารถ"]], tab, "ai-tab")}
    <div id="ai-body"></div>`);
  drawBody();
}
function drawBody() {
  if (tab === "chat") drawChat(); else if (tab === "settings") drawSettings(); else drawTools();
}

// ---------- chat ----------
const stepHtml = (s) => html`<div class="step ${s.status}">${icon(s.status === "error" ? "alert" : s.status === "pending" ? "clock" : "check", 14)} ${s.summary || s.tool}${s.error ? ` — ${s.error}` : ""}</div>`;
function actionCard(a) {
  return html`<div class="action-card" id="act-${a.id}"><b>${icon("alert", 16)} รอการยืนยัน</b><div class="small mt-s">${a.summary}</div>
    <div class="row gap-s mt-s"><button class="btn sm primary" data-act="ai-confirm" data-id="${a.id}">ยืนยันทำเลย</button><button class="btn sm" data-act="ai-cancel" data-id="${a.id}">ยกเลิก</button></div></div>`;
}
function msgHtml(m) {
  if (m.role === "user") return html`<div class="bubble me">${m.content}</div>`;
  const meta = m.meta || {};
  return html`<div class="bubble ai">${m.content}${(meta.steps || []).length ? html`<div class="mt-s">${meta.steps.map(stepHtml)}</div>` : ""}${(meta.pending || []).filter((p) => livePending.has(p.id)).map(actionCard)}</div>`;
}
let livePending = new Set();
function drawChat() {
  livePending = new Set(hist.pending.map((p) => p.id));
  $("#ai-body").innerHTML = html`<div class="card aichat"><div class="log" id="ailog">
      ${hist.messages.length ? hist.messages.map(msgHtml) : html`<div class="bubble ai">สวัสดีครับ ผมคือผู้ช่วย AI จัดการร้าน สั่งงานเป็นภาษาไทยได้เลย เช่น เพิ่มสินค้า ลดราคา สร้างคูปอง ตรวจเติมเงิน ตอบตั๋ว คืนเงิน ส่งประกาศ ฯลฯ — งานที่เสี่ยง (ปรับยอดเงิน/ลบ/คืนเงิน/อนุมัติ) ผมจะรอให้คุณกดยืนยันก่อนเสมอ</div>`}
      ${hist.pending.filter((p) => !hist.messages.some((m) => (m.meta?.pending || []).some((x) => x.id === p.id))).map((p) => html`<div class="bubble ai">งานที่ค้างรอยืนยัน:${actionCard(p)}</div>`)}
    </div>
    <div class="chips mt-s">${QUICK.map(([t, ic]) => html`<button class="chip" data-act="ai-quick" data-t="${t}">${icon(ic, 14)} ${t}</button>`)}</div>
    <details class="mt-s lib"><summary>คลังคำสั่ง (${LIBRARY.reduce((a, g) => a + g[1].length, 0)} คำสั่ง — กดเพื่อส่งทันที)</summary>${LIBRARY.map(([g, items]) => html`<div class="lib-g"><b class="small">${g}</b><div class="chips">${items.map(([l, t]) => html`<button class="chip sm" data-act="ai-quick" data-t="${t}">${l}</button>`)}</div></div>`)}</details>
    <form class="row gap mt-s" data-submit="ai-send"><input name="m" id="aiinput" placeholder="พิมพ์คำสั่ง เช่น “เพิ่มสินค้า Steam Wallet 100 ราคา 95 หมวดบัตรเติมเงิน”" autocomplete="off" maxlength="4000"><button class="btn primary" id="aisend">${icon("send", 16)}</button>
    <button type="button" class="btn" data-act="ai-clear" title="ล้างประวัติ">${icon("trash", 16)}</button></form></div>`.s;
  scrollLog();
}
const scrollLog = () => { const l = $("#ailog"); if (l) l.scrollTop = l.scrollHeight; };
function addBubble(cls, inner) { const l = $("#ailog"); if (!l) return null; const d = document.createElement("div"); d.className = "bubble " + cls; d.innerHTML = inner; l.appendChild(d); scrollLog(); return d; }
async function send(text) {
  if (busy || !text.trim()) return;
  if (tab !== "chat") { tab = "chat"; draw(); }
  busy = true;
  addBubble("me", esc(text));
  const wait = addBubble("ai", `<span class="spinner"></span> กำลังคิดและทำงาน…`);
  const inp = $("#aiinput"); if (inp) inp.value = "";
  try {
    const r = await api.post("/admin/ai/chat", { message: text });
    r.pending.forEach((p) => livePending.add(p.id));
    wait.innerHTML = html`${r.text}${r.steps.length ? html`<div class="mt-s">${r.steps.map(stepHtml)}</div>` : ""}${r.pending.map(actionCard)}${r.engine ? html`<div class="xs muted mt-s">โดย ${r.engine}</div>` : ""}`.s;
    scrollLog();
    window.dispatchEvent(new Event("gh:admin-event"));
  } catch (e) { wait.innerHTML = `⚠️ ${esc(e.message)}`; wait.classList.add("err"); }
  busy = false;
}
async function decide(el, ok) {
  const card = el.closest(".action-card"); card.querySelectorAll("button").forEach((b) => (b.disabled = true));
  const id = el.dataset.id;
  try {
    const r = await api.post(`/admin/ai/actions/${id}/${ok ? "confirm" : "cancel"}`, {});
    const txt = !ok ? "ยกเลิกแล้ว" : typeof r.result === "string" ? r.result : r.result?.message || r.result?.summary || "ดำเนินการเรียบร้อย ✓";
    $$(`[id="act-${id}"]`).forEach((c) => { c.innerHTML = `<b>${ok ? "✅" : "🚫"} ${esc(txt)}</b>`; });
    livePending.delete(Number(id));
    window.dispatchEvent(new Event("gh:admin-event"));
  } catch (e) { card.querySelectorAll("button").forEach((b) => (b.disabled = false)); throw e; }
}

// ---------- settings ----------
function drawSettings() {
  const c = cfg;
  $("#ai-body").innerHTML = html`<div class="grid g2"><form class="card stack" data-submit="ai-save" id="aicfg">
    <h3>เชื่อมต่อโมเดล AI</h3>
    <p class="hint">ไม่ตั้งค่าก็ใช้งานได้ด้วยโหมดภาษาไทยในตัว (ทำงานตามคำสั่งที่ระบบรู้จัก) ถ้าใส่ API Key จะเข้าใจคำสั่งอิสระ วิเคราะห์ และทำหลายขั้นตอนต่อเนื่องได้</p>
    <label class="field"><span>ค่าย AI</span><select name="provider" data-change="ai-prov">${c.providers.map((p) => html`<option value="${p.id}" ${p.id === c.provider ? "selected" : ""}>${p.name}</option>`)}</select></label>
    <label class="field"><span>API Key ${c.hasKey ? html`<span class="badge success">บันทึกแล้ว ${c.keyHint}</span>` : ""}</span><input name="apiKey" type="password" autocomplete="off" placeholder="${c.hasKey ? "เว้นว่างเพื่อใช้คีย์เดิม" : "วางคีย์ที่นี่"}"></label>
    <label class="field" id="baseurl-f"><span>Base URL (สำหรับ Custom / OpenAI-compatible)</span><input name="baseUrl" value="${c.baseUrl || ""}" placeholder="https://api.example.com/v1"></label>
    <label class="field"><span>โมเดล</span><div class="row gap-s"><input name="model" id="aimodel" list="aimodels" value="${c.model || ""}" placeholder="เช่น gpt-4o-mini, claude-sonnet-4-5, gemini-2.0-flash"><button type="button" class="btn" data-act="ai-models">${icon("refresh", 14)} โหลดรายชื่อ</button></div><datalist id="aimodels">${models.map((m) => html`<option value="${m}"></option>`)}</datalist></label>
    <hr><h3>ผู้ช่วยลูกค้าหน้าร้าน</h3>
    ${toggle("เปิดแชทผู้ช่วย AI ให้ลูกค้า", "assistantEnabled", c.assistantEnabled, "ตอบเรื่องสินค้า/ราคา/วิธีซื้อ (ไม่มีสิทธิ์แก้ข้อมูลใดๆ)")}
    ${field("ชื่อผู้ช่วย", "assistantName", c.assistantName)}
    <div class="row gap wrap"><button class="btn primary">บันทึก</button><button type="button" class="btn" data-act="ai-test">${icon("bolt", 14)} ทดสอบการเชื่อมต่อ</button><span id="ai-test-r" class="small"></span></div></form>
    <div class="card stack"><h3>คำแนะนำ</h3>
      <div class="small stack-s"><p><b>OpenAI / Groq / OpenRouter</b> — ใช้ API Key ของค่ายนั้น กด “โหลดรายชื่อ” เพื่อเลือกโมเดล</p><p><b>Anthropic (Claude)</b> — ใช้ API Key จาก console.anthropic.com</p><p><b>Google Gemini</b> — ใช้ API Key จาก Google AI Studio</p><p><b>Custom</b> — เซิร์ฟเวอร์ที่เข้ากับ OpenAI เช่น Ollama (<code>http://localhost:11434/v1</code>) หรือ LM Studio</p></div>
      <hr><p class="small muted">🔒 API Key เข้ารหัสเก็บฝั่งเซิร์ฟเวอร์ ไม่ถูกส่งกลับมาที่เบราว์เซอร์ · งานเสี่ยงต้องกดยืนยันทุกครั้ง · ถ้า AI อ่านข้อความจากลูกค้า (เช่น ตั๋ว/รีวิว) งานเขียนทั้งหมดหลังจากนั้นจะต้องยืนยันเพื่อกัน prompt injection</p></div></div>`.s;
  syncBase();
}
const syncBase = () => { const p = $("#aicfg [name=provider]")?.value; const f = $("#baseurl-f"); if (f) f.style.display = ["custom", "openai", "openrouter", "groq"].includes(p) ? "" : "none"; };

// ---------- tools ----------
async function drawTools() {
  $("#ai-body").innerHTML = loadingBox().s;
  tools ||= (await api.get("/admin/ai/tools")).tools;
  $("#ai-body").innerHTML = html`<div class="card"><p class="muted small mb">AI ทำได้ ${tools.length} อย่างในร้านของคุณ <span class="badge warn">ต้องยืนยัน</span> = ต้องให้คุณกดอนุมัติก่อน</p>
    <div class="grid g2">${tools.map((t) => html`<div class="row gap-s small" style="padding:6px 0;border-bottom:1px solid var(--border)"><code>${t.name}</code><span class="muted grow">${t.description}</span>${t.danger ? html`<span class="badge warn">ต้องยืนยัน</span>` : t.readonly ? html`<span class="badge">อ่าน</span>` : html`<span class="badge success">อัตโนมัติ</span>`}</div>`)}</div></div>`.s;
}

onMany({
  "ai-tab": (el) => { tab = el.dataset.k; draw(); },
  "ai-send": (f, d) => send(d.m || ""),
  "ai-quick": (el) => send(el.dataset.t),
  "ai-confirm": (el) => decide(el, true),
  "ai-cancel": (el) => decide(el, false),
  "ai-clear": async () => { if (!(await confirmBox("ล้างประวัติแชทและยกเลิกงานที่ค้างทั้งหมด?"))) return; await api.del("/admin/ai/history"); hist = await api.get("/admin/ai/history"); drawChat(); },
  "ai-prov": () => { syncBase(); models = []; const p = cfg.providers.find((x) => x.id === $("#aicfg [name=provider]").value); $("#aicfg [name=model]").value = p?.defaultModel || ""; },
  "ai-models": async (el) => {
    const f = $("#aicfg"); const d = formData(f); el.disabled = true;
    try { models = (await api.post("/admin/ai/models", { provider: d.provider, apiKey: d.apiKey, baseUrl: d.baseUrl })).models; $("#aimodels").innerHTML = models.map((m) => `<option value="${esc(m)}"></option>`).join(""); toast(`พบ ${models.length} โมเดล — คลิกช่องโมเดลเพื่อเลือก`, "success"); $("#aimodel").focus(); $("#aimodel").value = ""; }
    finally { el.disabled = false; }
  },
  "ai-save": async (f, d) => {
    await api.put("/admin/ai/config", { provider: d.provider, model: d.model, baseUrl: d.baseUrl, apiKey: d.apiKey, assistantEnabled: f.assistantEnabled.checked, assistantName: d.assistantName });
    cfg = await api.get("/admin/ai/config"); toast("บันทึกการตั้งค่า AI แล้ว", "success"); draw();
  },
  "ai-test": async () => {
    const r = $("#ai-test-r"); r.textContent = "กำลังทดสอบ…";
    try { const x = await api.post("/admin/ai/test", {}); r.innerHTML = `<span style="color:var(--success)">✓ ตอบกลับ “${esc(x.reply)}” (${x.ms} ms)</span>`; }
    catch (e) { r.innerHTML = `<span style="color:var(--danger)">✗ ${esc(e.message)}</span>`; }
  },
});
