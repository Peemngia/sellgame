import { api, state, html, icon, mount, $, baht, num } from "../lib.js";
import { route } from "../router.js";

route("/leaderboard", async () => {
  document.title = "อันดับ | " + state.boot.site.storeName;
  mount($("#view"), html`<div class="container"><div class="loading" style="padding:60px"><span class="spinner"></span></div></div>`);
  const d = await api.get("/leaderboard");
  const medal = (n) => (n <= 3 ? ["🥇", "🥈", "🥉"][n - 1] : n);
  mount($("#view"), html`<div class="container"><div class="section-head mt"><div><h1>${icon("trophy", 28)} อันดับประจำเดือน</h1><p>สรุปย้อนหลัง 30 วัน · ชื่อถูกปกปิดบางส่วนเพื่อความเป็นส่วนตัว</p></div></div>
    <div class="grid g2">
      <div class="card"><h3 class="mb">👑 ลูกค้ายอดซื้อสูงสุด</h3>${d.buyers.length ? d.buyers.map((b) => html`<div class="rank r${b.rank}"><span class="no">${medal(b.rank)}</span><div class="grow"><b>${b.name}</b><div class="xs muted">${b.orders} ออเดอร์</div></div><b>${baht(b.spent)}</b></div>`) : html`<p class="muted">ยังไม่มีข้อมูล เป็นคนแรกที่ติดอันดับสิ!</p>`}</div>
      <div class="card"><h3 class="mb">🔥 สินค้าขายดีที่สุด</h3>${d.products.length ? d.products.map((p, i) => html`<a class="rank r${i + 1}" href="/product/${p.id}"><span class="no">${medal(i + 1)}</span><div class="grow"><b>${p.name}</b></div><span class="badge">${num(p.sold)} ชิ้น</span></a>`) : html`<p class="muted">ยังไม่มีข้อมูล</p>`}</div>
    </div></div>`);
});
