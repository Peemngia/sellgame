import { api, state, html, icon, baht, num, mount, $, on, onMany, toast, fail, copy, dt } from "../lib.js";
import { route, render } from "../router.js";
import { refreshMe } from "../auth.js";
import { tierBadge } from "./account.js";

let spinning = false, rot = 0;
route("/rewards", async () => {
  if (!state.user) { mount($("#view"), html`<div class="container section"><div class="empty card">${icon("gift", 40)}<p>เข้าสู่ระบบเพื่อรับรางวัลประจำวัน เช็คอิน และสุ่มของรางวัล</p><button class="btn primary mt" data-act="login">เข้าสู่ระบบ</button></div></div>`); return; }
  mount($("#view"), html`<div class="container section"><div class="loading"><span class="spinner"></span></div></div>`);
  const [me, g, ref] = await Promise.all([refreshMe(), api.get("/gacha"), api.get("/me/referral")]);
  const u = state.user, site = state.boot.site, f = site.features, today = new Date().toISOString().slice(0, 10), done = u.lastCheckin === today;
  const link = `${location.origin}/?ref=${ref.code}`;
  mount($("#view"), html`<div class="container section" style="margin-top:20px"><h1 class="mb">${icon("gift", 26)} ศูนย์รางวัล</h1>
    <div class="grid g2" style="align-items:start">
      <div class="stack">
        ${f.checkin ? html`<div class="card"><div class="row between"><b>${icon("calendar", 18)} เช็คอินรายวัน</b><span class="badge accent">ต่อเนื่อง ${u.streak} วัน</span></div>
          <div class="row gap-s mt">${Array.from({ length: site.checkin.streakDays }, (_, i) => html`<div class="grow center-t card flat tight" style="padding:8px 2px;${i < (done ? u.streak : u.streak % site.checkin.streakDays) ? "background:var(--accent);color:#fff;border-color:var(--accent)" : ""}"><div class="xs">วัน ${i + 1}</div><b class="small">${i + 1 === site.checkin.streakDays ? "+" + (site.checkin.reward + site.checkin.streakBonus) : "+" + site.checkin.reward}</b></div>`)}</div>
          <button class="btn primary lg block mt" data-act="rw-checkin" ${done ? "disabled" : ""}>${done ? "เช็คอินวันนี้แล้ว ✓ กลับมาใหม่พรุ่งนี้" : "เช็คอินรับเครดิตฟรี"}</button></div>` : ""}
        <div class="card"><div class="row between"><b>${icon("coin", 18)} แต้มสะสม</b><b style="font-size:1.4rem">${num(u.points)}</b></div>
          <p class="small muted mt-s">ทุกการซื้อได้แต้มคืน ${site.loyalty.cashbackPercent}% · แลกเป็นเครดิต 1 แต้ม = ฿1 (ขั้นต่ำ 10 แต้ม)</p>
          <form class="input-group mt-s" data-submit="rw-redeem"><input name="points" type="number" min="10" max="${u.points}" placeholder="จำนวนแต้ม" required><button class="btn" ${u.points < 10 ? "disabled" : ""}>แลกเป็นเครดิต</button></form></div>
        ${f.referral ? html`<div class="card"><b>${icon("users", 18)} ชวนเพื่อน รับ ${baht(ref.bonus)}</b>
          <p class="small muted mt-s">เมื่อเพื่อนสมัครผ่านลิงก์ของคุณและซื้อครั้งแรกครบ ${baht(ref.minOrder)} คุณจะได้รับเครดิต ${baht(ref.bonus)} ทันที</p>
          <div class="secret mt-s"><span>${link}</span><button class="icon-btn" data-act="copy" data-text="${link}">${icon("copy", 16)}</button></div>
          <div class="row between small mt-s muted"><span>เพื่อนที่ชวน ${ref.friends.length} คน</span><span>ได้รับแล้ว ${baht(ref.earned)}</span></div>
          ${ref.friends.slice(0, 5).map((x) => html`<div class="row between small mt-s"><span>${x.username}</span>${x.rewarded ? html`<span class="badge success">ซื้อแล้ว</span>` : html`<span class="badge">รอซื้อครั้งแรก</span>`}</div>`)}</div>` : ""}
      </div>
      ${f.gacha ? html`<div class="card center-t"><b>${icon("dice", 18)} สุ่มรางวัล</b>
        <div class="mt-l mb" style="margin-bottom:28px"><div class="wheel" id="wheel" style="transform:rotate(${rot}deg)"><div class="wheel-center">${icon("gift", 38)}</div></div></div>
        <button class="btn accent lg block" data-act="rw-spin" id="spin-btn">${g.freeAvailable ? "สุ่มฟรีวันนี้!" : `สุ่มรางวัล ${baht(g.price)}`}</button>
        <div id="spin-result" class="mt"></div>
        <div class="divider"></div><div class="small muted" style="text-align:left"><b>รางวัลที่เป็นไปได้</b>${state.boot.gachaRewards.map((r) => html`<div class="row between mt-s"><span>${r.label}</span><span class="badge">${r.percent}%</span></div>`)}</div>
        ${g.history.length ? html`<div class="divider"></div><div class="small muted" style="text-align:left"><b>ประวัติล่าสุด</b>${g.history.slice(0, 5).map((h) => html`<div class="row between mt-s"><span>${h.label}</span><span class="xs">${dt(h.created_at)}</span></div>`)}</div>` : ""}
      </div>` : ""}
    </div></div>`);
  if (innerWidth < 820) document.querySelector(".grid.g2").style.gridTemplateColumns = "1fr";
});
onMany({
  "rw-checkin": async () => { const r = await api.post("/me/checkin"); toast(`เช็คอินสำเร็จ! +${baht(r.reward)}${r.bonus ? " (โบนัสครบรอบ!)" : ""}`, "gift", 4500); render(); },
  "rw-redeem": async (f, d) => { const r = await api.post("/me/points/redeem", d); toast("แลกแต้มสำเร็จ", "success"); render(); },
  "rw-spin": async (el) => {
    if (spinning) return; spinning = true; el.disabled = true;
    try {
      const r = await api.post("/gacha/spin");
      rot += 1440 + Math.floor(Math.random() * 360); $("#wheel").style.transform = `rotate(${rot}deg)`;
      await new Promise((res) => setTimeout(res, 4100));
      $("#spin-result").innerHTML = html`<div class="card accent"><div class="muted small">คุณได้รับ</div><div style="font-size:1.4rem;font-weight:700">${r.reward.label}</div>${r.couponCode ? html`<div class="secret mt-s"><span>${r.couponCode}</span><button class="icon-btn" data-act="copy" data-text="${r.couponCode}">${icon("copy", 16)}</button></div><div class="hint">ใช้ได้ภายใน 14 วัน (เฉพาะบัญชีคุณ)</div>` : ""}</div>`.s;
      toast("ยินดีด้วย! " + r.reward.label, "gift", 4500); await refreshMe();
      el.textContent = `สุ่มอีกครั้ง ${baht(state.gacha?.price ?? state.boot.site.gacha.price)}`;
    } finally { spinning = false; el.disabled = false; }
  },
});
