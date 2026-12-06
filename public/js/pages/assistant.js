import { api, state, html, icon, baht, mount, $, on, esc, toast, fail } from "../lib.js";
import { navigate } from "../router.js";

let open = false, hist = [], busy = false;
export function mountAssistant() {
  if (document.getElementById("assistant")) return;
  const ai = state.boot.site.ai;
  if (!ai.assistantEnabled) return;
  const w = document.createElement("div"); w.id = "assistant";
  w.innerHTML = `<button class="fab" data-act="as-toggle" aria-label="คุยกับ ${esc(ai.assistantName)}">${icon("robot", 26).s}</button>
  <section class="chatbox" id="chatbox" aria-label="ผู้ช่วย AI"><div class="chat-head"><div class="row gap-s"><b>${icon("robot", 20).s} ${esc(ai.assistantName)}</b><span class="badge" style="background:rgba(255,255,255,.2);color:#fff">AI ผู้ช่วย</span></div><button class="icon-btn" data-act="as-toggle" style="color:#fff" aria-label="ปิด">${icon("x").s}</button></div>
  <div class="chat-body" id="chat-body"></div><div class="chat-foot"><div class="quick" id="chat-quick"></div><form class="input-group mt-s" data-submit="as-send"><input name="message" placeholder="ถามเรื่องสินค้า ราคา การเติมเงิน..." maxlength="500" autocomplete="off"><button class="btn accent" aria-label="ส่ง">${icon("send", 16).s}</button></form></div></section>`;
  document.body.appendChild(w);
  push("ai", `สวัสดีครับ ผม${ai.assistantName} 👋 ถามเรื่องสินค้า ราคา สต็อก หรือวิธีเติมเงินได้เลยครับ`);
  $("#chat-quick").innerHTML = ["แนะนำสินค้าขายดี", "เติมเงินยังไง", "มีโปรโมชั่นไหม", "รหัสใช้ไม่ได้ทำไง"].map((q) => `<button class="chip" data-act="as-quick" data-q="${esc(q)}" type="button">${esc(q)}</button>`).join("");
}
function push(role, text, products = []) {
  hist.push({ role, text });
  const b = $("#chat-body"); if (!b) return;
  const d = document.createElement("div"); d.className = "stack-s";
  d.innerHTML = `<div class="msg ${role === "user" ? "me" : "them"}">${esc(text)}</div>` + products.slice(0, 3).map((p) => `<a class="mini-card" href="/product/${p.id}" data-close-chat><img src="${esc(p.image)}" alt=""><div class="grow"><div class="small bold">${esc(p.name)}</div><div class="small muted">${baht(p.price)} · ${p.stock > 0 ? "เหลือ " + p.stock : "หมด"}</div></div>${icon("right", 16).s}</a>`).join("");
  b.appendChild(d); b.scrollTop = b.scrollHeight;
}
async function send(text) {
  if (busy || !text.trim()) return; busy = true;
  push("user", text);
  const b = $("#chat-body"); const t = document.createElement("div"); t.className = "msg them typing"; t.innerHTML = "<span></span><span></span><span></span>"; b.appendChild(t); b.scrollTop = b.scrollHeight;
  try { const r = await api.post("/assistant", { message: text, history: hist.slice(-8) }); t.remove(); push("ai", r.reply, r.products); }
  catch (e) { t.remove(); push("ai", e.message); }
  finally { busy = false; }
}
on("as-toggle", () => { open = !open; $("#chatbox").classList.toggle("open", open); if (open) $("#chatbox input")?.focus(); });
on("as-send", (f, d) => { f.reset(); return send(d.message || ""); });
on("as-quick", (el) => send(el.dataset.q));
document.addEventListener("click", (e) => { if (e.target.closest("[data-close-chat]")) { open = false; $("#chatbox")?.classList.remove("open"); } });
