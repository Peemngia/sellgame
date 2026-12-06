import { api, state, store, html, icon, modal, toast, fail, on, copy } from "./lib.js";
import { navigate, render } from "./router.js";

export async function refreshMe() {
  if (!state.token) { state.user = null; return null; }
  try { const r = await api.get("/me"); state.user = r.user; state.unread = r.unread; state.gacha = r.gacha; }
  catch { state.user = null; }
  window.dispatchEvent(new Event("gh:user"));
  return state.user;
}
export function logout() {
  store.setToken(""); state.user = null; window.dispatchEvent(new Event("gh:user")); window.dispatchEvent(new Event("gh:logout"));
  toast("ออกจากระบบแล้ว", "info"); navigate("/");
}

let m = null;
export function openAuth(mode = "login", after) {
  const ref = new URLSearchParams(location.search).get("ref") || store.get("gh_ref", "");
  const draw = (mode, needs2fa = false, creds = {}) => m.set(html`
    <div class="tabs mb"><button class="tab ${mode === "login" ? "on" : ""}" data-act="auth-tab" data-mode="login">เข้าสู่ระบบ</button><button class="tab ${mode === "register" ? "on" : ""}" data-act="auth-tab" data-mode="register">สมัครสมาชิก</button></div>
    <form class="stack" data-submit="auth-${mode}" autocomplete="on">
      <label class="field"><span>ชื่อผู้ใช้</span><input name="username" required minlength="3" maxlength="24" autocomplete="username" value="${creds.username || ""}" ${needs2fa ? "readonly" : ""}></label>
      ${mode === "register" ? html`<label class="field"><span>อีเมล (ไม่บังคับ)</span><input name="email" type="email" autocomplete="email"></label>` : ""}
      <label class="field"><span>รหัสผ่าน ${mode === "register" ? "(อย่างน้อย 8 ตัวอักษร)" : ""}</span><input name="password" type="password" required minlength="${mode === "register" ? 8 : 1}" autocomplete="${mode === "login" ? "current-password" : "new-password"}" value="${creds.password || ""}" ${needs2fa ? "readonly" : ""}></label>
      ${needs2fa ? html`<label class="field"><span>รหัส 2FA 6 หลักจากแอป Authenticator</span><input name="totp" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autofocus autocomplete="one-time-code"></label>` : ""}
      ${mode === "register" ? html`<label class="field"><span>รหัสแนะนำเพื่อน (ถ้ามี)</span><input name="ref" value="${ref}" maxlength="20"></label>
        <label class="check"><input type="checkbox" required> ฉันยอมรับ<a href="/terms" data-close style="text-decoration:underline">เงื่อนไขการใช้บริการ</a></label>` : ""}
      <button class="btn primary lg">${mode === "login" ? "เข้าสู่ระบบ" : "สมัครสมาชิก"}</button>
    </form>`);
  m = modal("", { title: mode === "login" ? "ยินดีต้อนรับกลับมา" : "สร้างบัญชีใหม่", size: "sm" });
  draw(mode);
  const done = async (r) => {
    store.setToken(r.token); state.user = r.user; await refreshMe(); m.close();
    toast(`สวัสดี ${r.user.username}!`, "success"); window.dispatchEvent(new Event("gh:login"));
    if (r.user.mustChangePw) { toast("กรุณาเปลี่ยนรหัสผ่านชั่วคราวของคุณที่หน้าโปรไฟล์", "info", 6000); navigate("/profile"); }
    else if (after) after(); else render();
  };
  on("auth-tab", (el) => { m.el.querySelector("h3").textContent = el.dataset.mode === "login" ? "ยินดีต้อนรับกลับมา" : "สร้างบัญชีใหม่"; draw(el.dataset.mode); });
  on("auth-login", async (f, d) => {
    const r = await api.post("/auth/login", d);
    if (r.needs2fa) { draw("login", true, d); toast("กรุณากรอกรหัส 2FA", "info"); return; }
    await done(r);
  });
  on("auth-register", async (f, d) => { const r = await api.post("/auth/register", d); store.set("gh_ref", ""); await done(r); });
}
on("login", () => openAuth("login"));
on("register", () => openAuth("register"));
on("logout", logout);
