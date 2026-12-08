"use strict";
// "Smart Local" engine: understands common Thai admin commands without any API key and drives the
// exact same tools (and the same confirmation rules) as the LLM agent.
const { q } = require("../db");
const S = require("../services");
const { findProducts } = require("./tools");

const N = (s) => Number(String(s).replace(/,/g, ""));
const baht = (n) => "฿" + Number(n || 0).toLocaleString("th-TH", { maximumFractionDigits: 2 });
const first = (...a) => a.find((x) => x !== undefined && x !== null && x !== "");

async function handle(admin, text, { runTool, queueAction, byName, isDanger }) {
  const t = text.trim();
  const steps = [], pending = [];
  let tainted = false;
  const call = (name, args = {}) => {
    const tool = byName[name];
    if (isDanger(tool, args, tainted)) {
      const p = queueAction(tool, args, admin); pending.push(p);
      steps.push({ tool: name, args, status: "pending", summary: p.summary });
      return { pending: p };
    }
    try {
      const out = runTool(tool, args, admin);
      if (tool.untrusted) tainted = true;
      let summary = name; try { summary = tool.summarize ? tool.summarize(args) : name; } catch {}
      steps.push({ tool: name, args, status: "ok", summary });
      return { out };
    } catch (e) { steps.push({ tool: name, args, status: "error", summary: name, error: e.message }); return { error: e.message }; }
  };
  const done = (msg) => ({ text: msg, steps, pending, engine: "local" });
  const fail = (r) => done("ทำไม่สำเร็จ: " + r.error);
  const pendMsg = (r, what) => done(`เตรียมคำสั่ง "${what}" แล้ว — กรุณากดยืนยันด้านล่างเพื่อดำเนินการ (ยังไม่มีอะไรเปลี่ยนแปลง)`);

  let m;
  // ---- help ----
  if (/^(ช่วย|help|ทำอะไรได้|คำสั่ง)/i.test(t)) return done(HELP);

  // ---- analysis / overview ----
  if (/(วิเคราะห์|สรุป|ภาพรวม|ยอดขาย|รายงาน|ร้านเป็นยังไง)/.test(t) && !/(ประกาศ|ตั๋ว)/.test(t)) {
    const days = N(first((t.match(/(\d+)\s*วัน/) || [])[1], /เดือน/.test(t) ? 30 : /สัปดาห์|อาทิตย์/.test(t) ? 7 : 7));
    const r = call("store_overview", { days }); if (r.error) return fail(r);
    const d = r.out, k = d.kpi;
    const growth = k.revenuePrev ? Math.round(((k.revenue - k.revenuePrev) / k.revenuePrev) * 100) : null;
    const lines = [`📊 สรุปร้าน ${d.days} วันล่าสุด`, `• ยอดขาย ${baht(k.revenue)} จาก ${k.orders} ออเดอร์ (เฉลี่ย ${baht(k.avgOrder)}/ออเดอร์)${growth !== null ? ` — ${growth >= 0 ? "เพิ่มขึ้น" : "ลดลง"} ${Math.abs(growth)}% จากช่วงก่อนหน้า` : ""}`,
      `• กำไรขั้นต้น ${baht(k.profit)} | เติมเงินเข้า ${baht(k.topups)} | สมาชิกใหม่ ${k.newUsers} คน (ทั้งหมด ${k.members})`,
      `• เครดิตค้างในระบบ ${baht(k.liabilities)} | มูลค่าสต็อก ${baht(k.stockValue)}`];
    if (d.topProducts.length) lines.push("🏆 ขายดี: " + d.topProducts.slice(0, 3).map((p) => `${p.name} (${p.qty} ชิ้น)`).join(", "));
    if (d.topCustomers.length) lines.push("👑 ลูกค้าเด่น: " + d.topCustomers.slice(0, 3).map((c) => `${c.username} ${baht(c.spent)}`).join(", "));
    if (d.lowStock.length) lines.push("⚠️ สต็อกใกล้หมด: " + d.lowStock.map((p) => `${p.name} (${p.stock})`).join(", "));
    const pn = d.pending; if (pn.topups || pn.tickets) lines.push(`🔔 รอดำเนินการ: เติมเงิน ${pn.topups} | ตั๋ว ${pn.tickets} | รีวิวยังไม่ตอบ ${pn.reviews}`);
    return done(lines.join("\n"));
  }

  if (/(สต็อก|ของ).*(ใกล้หมด|หมด|เหลือน้อย)|ใกล้หมด/.test(t) && !/เติม|เพิ่ม/.test(t)) {
    const r = call("low_stock"); if (r.error) return fail(r);
    return done(r.out.length ? "⚠️ สินค้าที่ต้องเติมสต็อก:\n" + r.out.map((p) => `• ${p.name} — เหลือ ${p.stock} ชิ้น`).join("\n") : "✅ ตอนนี้ไม่มีสินค้าที่สต็อกใกล้หมดครับ");
  }

  // ---- topups ----
  if (/(อนุมัติ).*(สลิป|เติมเงิน|ทั้งหมด)/.test(t) && !/TOP-/i.test(t)) {
    const risk = (t.match(/ความเสี่ยง\s*(?:ไม่เกิน|ต่ำกว่า|<=?)?\s*(\d+)/) || [])[1];
    const r = call("approve_safe_topups", { maxRisk: risk ? N(risk) : 30 }); if (r.error) return fail(r);
    return pendMsg(r, "อนุมัติเติมเงินความเสี่ยงต่ำ");
  }
  if ((m = /(อนุมัติ|ปฏิเสธ|ไม่อนุมัติ)\s*(TOP-[A-Z0-9]+)/i.exec(t))) {
    const approve = m[1] === "อนุมัติ";
    const r = call(approve ? "approve_topup" : "reject_topup", { code: m[2].toUpperCase(), reason: "ปฏิเสธโดยแอดมิน" }); if (r.error) return fail(r);
    return pendMsg(r, `${m[1]} ${m[2]}`);
  }
  if (/(เติมเงิน|สลิป).*(รอ|ค้าง|ตรวจ)|รอตรวจ/.test(t)) {
    const r = call("list_pending_topups"); if (r.error) return fail(r);
    return done(r.out.length ? `💳 รอตรวจสอบ ${r.out.length} รายการ:\n` + r.out.map((x) => `• ${x.code} ${x.username} ${baht(x.amount)} [${x.channel}] ความเสี่ยง ${x.risk_score}`).join("\n") + "\n\nพิมพ์ \"อนุมัติสลิปทั้งหมด\" เพื่ออนุมัติรายการความเสี่ยงต่ำ" : "ไม่มีรายการเติมเงินที่รอตรวจครับ ✅");
  }

  // ---- tickets / reviews / coupons / users / orders (read) ----
  if (/(ตั๋ว|ปัญหา|เคลม).*(ค้าง|เปิด|รอ|ทั้งหมด)?/.test(t) && !/ตอบ/.test(t)) {
    const r = call("list_open_tickets"); if (r.error) return fail(r);
    return done(r.out.length ? `🎫 ตั๋วที่ยังเปิด ${r.out.length} รายการ:\n` + r.out.map((x) => `• ${x.code} [${x.category}] ${x.username}: ${x.subject}`).join("\n") : "ไม่มีตั๋วค้างครับ ✅");
  }
  if (/รีวิว/.test(t) && !/ตอบ|ซ่อน/.test(t)) {
    const r = call("recent_reviews", { limit: 8 }); if (r.error) return fail(r);
    return done(r.out.length ? "⭐ รีวิวล่าสุด:\n" + r.out.map((x) => `• #${x.id} ${x.product} — ${x.username} ${"★".repeat(x.rating)} "${(x.comment || "").slice(0, 50)}"${x.reply ? " (ตอบแล้ว)" : ""}`).join("\n") : "ยังไม่มีรีวิวครับ");
  }
  if (/(ดู|แสดง|รายการ).*(คูปอง|โค้ด)|^คูปอง/.test(t)) {
    const r = call("list_coupons", {}); if (r.error) return fail(r);
    return done("🎟️ โค้ดทั้งหมด:\n" + r.out.map((c) => `• ${c.code} [${c.type}] ${c.type === "percent" ? c.value + "%" : baht(c.value)} ใช้แล้ว ${c.used}/${c.max_uses} ${c.active ? "" : "(ปิด)"}`).join("\n"));
  }
  if ((m = /(?:ค้นหา|หา|ดู)(?:สมาชิก|ผู้ใช้|ลูกค้า|user)\s+(\S+)/i.exec(t))) {
    const r = call("find_users", { query: m[1] }); if (r.error) return fail(r);
    return done(r.out.length ? "👥 พบสมาชิก:\n" + r.out.map((u) => `• ${u.username} (${u.role}) เครดิต ${baht(u.balance)} ซื้อสะสม ${baht(u.total_spent)}${u.banned ? " [ถูกระงับ]" : ""}`).join("\n") : "ไม่พบสมาชิกที่ค้นหาครับ");
  }
  if ((m = /(?:ออเดอร์|คำสั่งซื้อ)\s*(ORD-[A-Z0-9]+)?/i.exec(t)) && /ออเดอร์|คำสั่งซื้อ/.test(t) && !/คืนเงิน/.test(t)) {
    const r = call("list_orders", { query: m[1] || "", limit: 8 }); if (r.error) return fail(r);
    return done("🧾 ออเดอร์ล่าสุด:\n" + r.out.map((o) => `• ${o.code} ${o.username} ${baht(o.total)} [${o.status}] ${o.created_at}`).join("\n"));
  }
  if (/(ลูกค้า|สมาชิก).*(ดีเด่น|ซื้อเยอะ|vip|top)/i.test(t)) {
    const r = call("store_overview", { days: 30 }); if (r.error) return fail(r);
    return done("👑 ลูกค้าซื้อสูงสุด 30 วัน:\n" + (r.out.topCustomers.map((c, i) => `${i + 1}. ${c.username} ${baht(c.spent)} (${c.orders} ออเดอร์)`).join("\n") || "ยังไม่มีข้อมูล"));
  }

  // ---- refunds / ban / credit ----
  if ((m = /คืนเงิน\s*(?:ออเดอร์)?\s*(ORD-[A-Z0-9]+)/i.exec(t))) {
    const r = call("refund_order", { code: m[1].toUpperCase(), reason: "คืนเงินโดยแอดมิน" }); if (r.error) return fail(r);
    return pendMsg(r, `คืนเงิน ${m[1]}`);
  }
  if ((m = /(ปลดแบน|ปลดระงับ|แบน|ระงับ)(?:สมาชิก|ผู้ใช้|บัญชี)?\s+(\S+)/.exec(t))) {
    const r = call("ban_user", { username: m[2], banned: !/ปลด/.test(m[1]) }); if (r.error) return fail(r);
    return pendMsg(r, `${m[1]} ${m[2]}`);
  }
  if (/(แจก|เพิ่ม|ให้)เครดิต.*(ทุกคน|ทั้งหมด)/.test(t)) {
    const a = (t.match(/([\d,]+(?:\.\d+)?)\s*(?:บาท|฿|เครดิต)?/) || [])[1];
    if (!a) return done("กรุณาระบุจำนวนเงิน เช่น \"แจกเครดิตทุกคน 20 บาท\"");
    const r = call("grant_credit_all", { amount: N(a), reason: "แจกเครดิตกิจกรรม" }); if (r.error) return fail(r);
    return pendMsg(r, "แจกเครดิตทุกคน");
  }
  if ((m = /(เพิ่ม|ให้|หัก|ลด)เครดิต(?:ให้)?\s+(\S+)\s+([\d,]+(?:\.\d+)?)/.exec(t))) {
    const amt = N(m[3]) * (/(หัก|ลด)/.test(m[1]) ? -1 : 1);
    const r = call("adjust_balance", { username: m[2], amount: amt, note: "ปรับโดยแอดมินผ่าน AI" }); if (r.error) return fail(r);
    return pendMsg(r, `${m[1]}เครดิต ${m[2]} ${m[3]}`);
  }

  // ---- gift codes & coupons ----
  if (/กิ๊ฟโค้ด|กิฟต์โค้ด|gift\s*code/i.test(t) && /สร้าง|ทำ|เพิ่ม/.test(t)) {
    const v = (t.match(/([\d,]+)\s*(?:บาท|฿)/) || [])[1], c = (t.match(/(\d+)\s*(?:โค้ด|ใบ|ชุด)/) || [])[1], u = (t.match(/(\d+)\s*(?:สิทธิ์|คน)/) || [])[1];
    if (!v) return done("ระบุมูลค่าด้วยครับ เช่น \"สร้างกิ๊ฟโค้ด 50 บาท 5 โค้ด\"");
    const r = call("create_gift_codes", { value: N(v), count: c ? N(c) : 1, maxUses: u ? N(u) : 1 }); if (r.error) return fail(r);
    return pendMsg(r, "สร้างกิ๊ฟโค้ด");
  }
  if (/(สร้าง|เพิ่ม|ทำ).*(โค้ด|คูปอง)/.test(t)) {
    const pct = (t.match(/([\d.]+)\s*%/) || [])[1], fix = (t.match(/([\d,]+)\s*บาท/) || [])[1];
    const code = (t.match(/ชื่อ\s*([A-Za-z0-9_-]+)/) || [])[1], uses = (t.match(/([\d,]+)\s*สิทธิ์/) || [])[1], days = (t.match(/(\d+)\s*วัน/) || [])[1], min = (t.match(/ขั้นต่ำ\s*([\d,]+)/) || [])[1];
    if (!pct && !fix) return done("ระบุส่วนลดด้วยครับ เช่น \"สร้างโค้ดส่วนลด 15% ชื่อ SAVE15 จำนวน 50 สิทธิ์ หมดอายุ 7 วัน\"");
    const r = call("create_coupon", { code, type: pct ? "percent" : "fixed", value: N(pct || fix), maxUses: uses ? N(uses) : 100, expiresInDays: days ? N(days) : undefined, minSpend: min ? N(min) : 0 });
    if (r.error) return fail(r);
    return done(`✅ สร้างโค้ด ${r.out.code} แล้ว (${pct ? pct + "%" : baht(fix)})`);
  }
  if ((m = /(เปิด|ปิด)(?:ใช้งาน)?(?:โค้ด|คูปอง)\s*([A-Za-z0-9_-]+)/.exec(t))) {
    const r = call("toggle_coupon", { code: m[2].toUpperCase(), active: m[1] === "เปิด" }); if (r.error) return fail(r);
    return done(`✅ ${m[1]}โค้ด ${m[2].toUpperCase()} แล้ว`);
  }

  // ---- settings ----
  if ((m = /(?:เปลี่ยน|ตั้ง)ชื่อร้าน(?:เป็น|ว่า)?\s*["']?(.+?)["']?\s*$/.exec(t))) {
    const r = call("update_settings", { storeName: m[1], heroTitle: `ยินดีต้อนรับสู่ ${m[1]} ร้านขายรหัสเกมอัตโนมัติ` }); if (r.error) return fail(r);
    return done(`✅ เปลี่ยนชื่อร้านเป็น "${m[1]}" แล้ว`);
  }
  if (/(เปลี่ยน|ตั้ง).*สี/.test(t)) {
    const map = { น้ำเงิน: "#1d4ed8", ฟ้า: "#0284c7", แดง: "#dc2626", เขียว: "#059669", ม่วง: "#7c3aed", ส้ม: "#ea580c", ดำ: "#111827", ชมพู: "#db2777", เหลือง: "#ca8a04" };
    const hex = (t.match(/#[0-9a-fA-F]{6}/) || [])[0] || Object.entries(map).find(([k]) => t.includes(k))?.[1];
    if (!hex) return done("ระบุสีด้วยครับ เช่น \"เปลี่ยนสีหลักเป็นสีม่วง\" หรือ \"#7c3aed\"");
    const r = call("update_settings", /เน้น/.test(t) ? { accentColor: hex } : { primaryColor: hex }); if (r.error) return fail(r);
    return done(`✅ เปลี่ยนสี${/เน้น/.test(t) ? "เน้น" : "หลัก"}เป็น ${hex} แล้ว`);
  }
  if (/ปิดปรับปรุง|ปิดร้าน|เปิดร้าน|ยกเลิกปิดปรับปรุง/.test(t)) {
    const on = /ปิดปรับปรุง|ปิดร้าน/.test(t) && !/ยกเลิก|เปิดร้าน/.test(t);
    const r = call("update_settings", { maintenanceMode: on }); if (r.error) return fail(r);
    return pendMsg(r, on ? "ปิดร้านปรับปรุง" : "เปิดร้านปกติ");
  }
  if (/ประกาศ/.test(t) && /(เปลี่ยน|ตั้ง|อัปเดต|แก้|เขียน|ประกาศว่า|ประกาศเป็น)/.test(t)) {
    const x = /ประกาศ(?:เป็น|ว่า)?\s*[:：]?\s*["']?(.+?)["']?\s*$/s.exec(t);
    const msg = x && x[1].length > 4 && !/^(โปรโมชั่น|ให้|หน้าร้าน)/.test(x[1]) ? x[1] : `🔥 โปรโมชั่นพิเศษจาก ${require("../db").getSite().storeName}! ซื้อรหัสเกมส่งอัตโนมัติ 24 ชม. ใช้โค้ดส่วนลดที่ร้านได้เลย`;
    const r = call("update_settings", { announcement: msg, showAnnouncement: true }); if (r.error) return fail(r);
    return done(`✅ อัปเดตประกาศหน้าร้านเป็น:\n"${msg}"`);
  }
  if ((m = /(?:ส่งแจ้งเตือน|แจ้งเตือน|broadcast)(?:ทุกคน|สมาชิกทุกคน)?\s*[:：]?\s*(.+)/is.exec(t)) && /ทุกคน|สมาชิก/.test(t)) {
    const body = m[1].replace(/^(ทุกคน|สมาชิกทุกคน)\s*[:：]?\s*/, "");
    const r = call("send_broadcast", { title: body.slice(0, 60), body }); if (r.error) return fail(r);
    return pendMsg(r, "ส่งแจ้งเตือนทุกคน");
  }

  // ---- extended commands (analytics / catalogue / ops) ----
  {
    const days = +((t.match(/(\d+)\s*วัน/) || [])[1] || 30);
    const fm = (n) => "฿" + Number(n || 0).toLocaleString("th-TH");
    const READ = [
      [/ยอดขาย.*หมวด|หมวด.*ยอดขาย|กำไร.*หมวด/, "sales_by_category", { days }, (o) => o.map((r) => `• ${r.category}: ${r.qty} ชิ้น ยอด ${fm(r.revenue)} กำไร ${fm(r.profit)}`).join("\n") || "ยังไม่มียอดขาย"],
      [/กำไรสูงสุด|ทำกำไร.*(ดี|สูง)|สินค้า.*กำไร/, "top_products_by_profit", { days }, (o) => o.map((r, i) => `${i + 1}. ${r.name} — กำไร ${fm(r.profit)} (${r.qty} ชิ้น)`).join("\n") || "ยังไม่มียอดขาย"],
      [/ช่วงเวลา.*ขายดี|ขายดี.*ช่วง|กี่โมง.*ขาย|เวลา.*ปล่อยโปร/, "hourly_sales", { days }, (o) => `⏰ ${o.tip}\nรายชั่วโมง: ${o.byHour.map((n, h) => (n ? `${h}น.=${n}` : "")).filter(Boolean).join(" ")}`],
      [/แบ่งกลุ่มลูกค้า|กลุ่มลูกค้า|segment/i, "customer_segments", {}, (o) => `👥 สมาชิก ${o.total} | ยังไม่เคยซื้อ ${o.neverBought} | ใหม่ 7 วัน ${o.newThisWeek} | ซื้อซ้ำ ${o.repeat} | หายไป 30 วัน ${o.dormant30d}\n👑 VIP: ${o.vip.map((v) => `${v.username} ${fm(v.total_spent)}`).join(", ")}`],
      [/ลูกค้า.*(หายไป|ไม่ซื้อ|หลับ)|เรียกลูกค้ากลับ/, "inactive_customers", { days }, (o) => o.length ? o.map((r) => `• ${r.username} (ซื้อรวม ${fm(r.total_spent)}, ล่าสุด ${r.last_order})`).join("\n") : "ไม่มีลูกค้าที่หายไปนานตามเกณฑ์"],
      [/สินค้า.*(ขายไม่ออก|ค้างสต็อก|ไม่มียอด)|ขายไม่ออก/, "stale_products", { days }, (o) => o.length ? "🐌 สินค้ามีสต็อกแต่ไม่มียอดขาย:\n" + o.map((r) => `• ${r.name} (สต็อก ${r.stock})`).join("\n") : "ทุกสินค้ามียอดขายในช่วงนี้ 👍"],
      [/ควรเติม|แนะนำ.*เติมสต็อก|สต็อก.*พอขาย|restock/i, "restock_suggestions", {}, (o) => o.length ? "📦 ควรเติมสต็อก:\n" + o.map((r) => `• ${r.name} — เหลือ ${r.stock} พอขายอีก ~${r.daysLeft} วัน`).join("\n") : "สต็อกเพียงพอสำหรับ 7 วันข้างหน้า"],
      [/กำไรต่ำ|ขาดทุน|margin/i, "low_margin_products", {}, (o) => o.length ? "💸 สินค้ากำไรต่ำ:\n" + o.map((r) => `• ${r.name}: margin ${r.marginPercent}%`).join("\n") : "ไม่มีสินค้ากำไรต่ำกว่าเกณฑ์ ✅"],
      [/รายงาน.*คืนเงิน|สรุป.*คืนเงิน|คืนเงิน.*สรุป/, "refund_report", { days }, (o) => `↩️ คืนเงิน ${o.totals.orders} ออเดอร์ รวม ${fm(o.totals.amount)}${o.topProducts.length ? "\nสินค้าถูกคืนบ่อย: " + o.topProducts.map((x) => `${x.name} (${x.n})`).join(", ") : ""}`],
      [/สถิติ.*คูปอง|คูปอง.*(สถิติ|ผลลัพธ์|ใช้บ่อย)/, "coupon_stats", { days }, (o) => o.length ? o.map((r) => `• ${r.code}: ใช้ ${r.uses} ครั้ง ลดไป ${fm(r.discounted)}`).join("\n") : "ยังไม่มีการใช้คูปอง"],
      [/สถิติ.*(สุ่ม|กาชา)|(สุ่ม|กาชา).*(สถิติ|กำไร|ขาดทุน)/, "gacha_stats", { days }, (o) => `🎰 สุ่ม ${o.spins} ครั้ง รับ ${fm(o.revenue)} จ่ายเครดิต ${fm(o.paidCredit)} → ร้านได้สุทธิ ${fm(o.netProfit)}`],
      [/ระดับสมาชิก.*(กี่|จำนวน|สรุป)|tier.*(สรุป|จำนวน)|เครดิตค้าง/i, "loyalty_overview", {}, (o) => `🏅 ${Object.entries(o.tiers).map(([k, v]) => `${k} ${v}`).join(" | ")}\nเครดิตค้างในระบบ ${fm(o.creditOutstanding)} | แต้มค้าง ${o.pointsOutstanding}`],
      [/อันดับ.*ชวนเพื่อน|ชวนเพื่อน.*(เยอะ|อันดับ)/, "referral_leaderboard", {}, (o) => o.length ? o.map((r, i) => `${i + 1}. ${r.username} — ชวน ${r.invited} คน`).join("\n") : "ยังไม่มีการชวนเพื่อน"],
      [/รีวิว.*(แย่|ต่ำ|ดาวน้อย)/, "low_rating_reviews", {}, (o) => o.length ? o.map((r) => `• #${r.id} ${r.product} ${r.rating}★ โดย ${r.username}: ${String(r.comment).slice(0, 80)}${r.reply ? " (ตอบแล้ว)" : ""}`).join("\n") : "ไม่มีรีวิวคะแนนต่ำ 🎉"],
      [/โครงสร้างหมวด|ดูหมวด(หมู่)?ทั้งหมด|รายการหมวด/, "category_tree", {}, (o) => o.map((c) => `📁 ${c.name} (${c.products})${c.children.map((x) => `\n   └ ${x.name} (${x.products})`).join("")}`).join("\n") || "ยังไม่มีหมวดหมู่"],
      [/งานค้าง|สรุปงาน|ต้องทำอะไร|pending/i, "pending_summary", {}, (o) => `🔔 เติมเงินรอ ${o.topups} | ตั๋วเปิด ${o.tickets} | รีวิวยังไม่ตอบ ${o.unansweredReviews} | สินค้าหมดสต็อก ${o.outOfStock} | คำสั่ง AI รอยืนยัน ${o.aiActionsWaiting}`],
      [/ความปลอดภัย|security/i, "security_overview", {}, (o) => `🛡️ ล็อกอินล้มเหลว 24 ชม.: ${o.failedLogins24h}\nบัญชีที่ส่งสลิปปลอม: ${o.fakeSlipUsers.map((u) => `${u.username}(${u.strikes})`).join(", ") || "-"}\nทีมงานที่ยังไม่เปิด 2FA: ${o.staffWithout2FA.join(", ") || "-"}\nบัญชีถูกระงับ: ${o.bannedUsers}`],
      [/สุขภาพระบบ|ระบบปกติ|system.?health|สถานะระบบ/i, "system_health", {}, (o) => `🩺 ฐานข้อมูล ${o.dbSizeMB} MB | ทำงานมาแล้ว ${o.uptimeHours} ชม. | ไฟล์สำรอง ${o.backups}\nตั้งค่าแล้ว: ${Object.entries(o.configured).map(([k, v]) => `${v ? "✅" : "❌"}${k}`).join(" ")}`],
      [/สรุปเช้า|briefing|สรุปประจำวัน|สรุปเมื่อวาน/i, "daily_briefing", {}, (o) => `☀️ เมื่อวาน ${o.yesterday.orders} ออเดอร์ ยอด ${fm(o.yesterday.revenue)} | สมาชิกใหม่ ${o.newUsers}\n🔔 รอ: เติมเงิน ${o.pending.topups} ตั๋ว ${o.pending.tickets}${o.lowStock.length ? "\n⚠️ สต็อกต่ำ: " + o.lowStock.map((p) => `${p.name}(${p.stock})`).join(", ") : ""}`],
    ];
    for (const [re, tool, args, fmt] of READ) if (re.test(t)) { const r = call(tool, args); if (r.error) return fail(r); return done(fmt(r.out)); }

    if ((m = /สำรองข้อมูล(?:ตอนนี้|เลย)?|backup/i.exec(t)) && !/รายการ|ดู/.test(t)) { const r = call("backup_now"); if (r.error) return fail(r); return done(`💾 สำรองข้อมูลแล้ว: ${r.out?.file || ""}`); }
    if ((m = /(?:ลด|โปร|เซล).*?(\d{1,2})\s*%.*?(?:ทั้งหมวด|หมวด)\s*(.+)/.exec(t)) || (m = /(?:ทั้งหมวด|หมวด)\s*(.+?)\s*(?:ลด|เซล|โปร)\s*(\d{1,2})\s*%/.exec(t))) {
      const [pc, cname] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]]; const hours = +((t.match(/(\d+)\s*(?:ชม|ชั่วโมง)/) || [])[1] || 0) || undefined;
      const r = call("bulk_sale", { category: cname.replace(/\s*(?:นาน|เป็นเวลา|\d+\s*(?:ชม|ชั่วโมง)).*$/, "").trim(), percentOff: +pc, hours }); if (r.error) return fail(r);
      return r.pending ? pendMsg(r, `ลดราคา ${pc}% หมวด ${cname}`) : done(`✅ ลดราคา ${pc}% แล้ว ${r.out.updated} สินค้า${r.out.skippedBelowCost?.length ? `\n⚠️ ข้ามเพราะต่ำกว่าต้นทุน: ${r.out.skippedBelowCost.join(", ")}` : ""}`);
    }
    if (/(ยกเลิก|เลิก|จบ).*(โปร|เซล|ลดราคา)(ทั้งหมด|ทั้งร้าน)?/.test(t)) { const r = call("end_all_sales", {}); if (r.error) return fail(r); return done(`✅ ยกเลิกโปรโมชั่นแล้ว ${r.out.cleared} สินค้า`); }
    if ((m = /(?:ขึ้นราคา|ปรับราคา(?:ขึ้น)?|ลดราคาปกติ)\s*(-?\d+(?:\.\d+)?)\s*%.*?(?:หมวด|ทั้งหมวด)\s*(.+)/.exec(t))) { const pc = /ลดราคาปกติ/.test(t) ? -Math.abs(+m[1]) : +m[1]; const r = call("bulk_price_change", { category: m[2].trim(), percent: pc }); if (r.error) return fail(r); return pendMsg(r, `ปรับราคา ${pc}% หมวด ${m[2].trim()}`); }
    if ((m = /(?:สร้าง|เพิ่ม)หมวด(?:หมู่)?ย่อย\s*(.+?)\s*(?:ใน|ใต้|ของ)\s*(?:หมวด)?\s*(.+)/.exec(t))) { const r = call("create_subcategory", { name: m[1].trim(), parent: m[2].trim() }); if (r.error) return fail(r); return done(`✅ สร้างหมวดย่อย "${m[1].trim()}" ใน "${m[2].trim()}" แล้ว`); }
    if ((m = /ย้ายสินค้า\s*(?:ทั้ง)?หมวด\s*(.+?)\s*(?:ไป|ไปที่|ไปยัง)\s*(?:หมวด)?\s*(.+)/.exec(t))) { const r = call("move_products_to_category", { fromCategory: m[1].trim(), toCategory: m[2].trim() }); if (r.error) return fail(r); return done(`✅ ย้ายแล้ว ${r.out.moved} สินค้า ไปหมวด "${r.out.to}"`); }
    if ((m = /(เปิด|ปิด)(?:ขาย|การขาย)\s*(?:สินค้า)?\s*(.+)/.exec(t)) && !/ร้าน/.test(m[2])) { const hits = findProducts(m[2], 2); if (hits.length !== 1) return done(hits.length ? "พบหลายสินค้า ระบุให้ชัดขึ้นครับ: " + hits.map((h) => h.name).join(", ") : `ไม่พบสินค้า "${m[2]}"`); const r = call("toggle_product", { productId: hits[0].id, active: m[1] === "เปิด" }); if (r.error) return fail(r); return done(`✅ ${m[1]}ขาย "${hits[0].name}" แล้ว`); }
    if (/เติมคำอธิบาย|เขียนคำอธิบาย.*(ที่ว่าง|ทุกสินค้า|ที่ยังไม่มี)/.test(t)) { const r = call("fill_missing_descriptions", {}); if (r.error) return fail(r); return done(`✅ เติมคำอธิบายให้ ${r.out.filled} สินค้าแล้ว (ตรวจแก้ได้ที่หน้าสินค้า)`); }
    if ((m = /(?:ตั้ง|เปิด)ป๊อปอัป\s*[:：]?\s*(.+)/.exec(t))) { const r = call("set_popup", { enabled: true, title: m[1].slice(0, 60), body: m[1] }); if (r.error) return fail(r); return done(`✅ ตั้งป๊อปอัป: "${m[1].slice(0, 60)}" แล้ว`); }
    if (/ปิดป๊อปอัป/.test(t)) { const r = call("set_popup", { enabled: false }); if (r.error) return fail(r); return done("✅ ปิดป๊อปอัปแล้ว"); }
    if ((m = /(เปิด|ปิด)(?:ฟีเจอร์|ระบบ)\s*(สุ่ม|เช็คอิน|รีวิว|ตั๋ว|ชวนเพื่อน|โปรด|ผู้ช่วย|แจ้งเตือนซื้อ|แฟลช)/.exec(t))) { const map = { สุ่ม: "gacha", เช็คอิน: "checkin", รีวิว: "reviews", ตั๋ว: "tickets", ชวนเพื่อน: "referral", โปรด: "favorites", ผู้ช่วย: "assistant", แจ้งเตือนซื้อ: "liveToast", แฟลช: "flashSale" }; const r = call("toggle_feature", { feature: map[m[2]], enabled: m[1] === "เปิด" }); if (r.error) return fail(r); return done(`✅ ${m[1]}ระบบ${m[2]}แล้ว`); }
    if ((m = /ปลดแบน\s*(\S+)|ปลดระงับ\s*(\S+)/.exec(t))) { const r = call("unban_user", { username: m[1] || m[2] }); if (r.error) return fail(r); return pendMsg(r, `ปลดระงับ ${m[1] || m[2]}`); }
    if ((m = /(?:ให้|เพิ่ม)แต้ม\s*(\S+)\s*(\d+)/.exec(t)) || (m = /(?:ให้|เพิ่ม)\s*(\d+)\s*แต้ม\s*(?:แก่|ให้)?\s*(\S+)/.exec(t))) { const [u, n] = /^\d+$/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]]; const r = call("grant_points", { username: u, points: +n, reason: "แอดมินให้ผ่าน AI" }); if (r.error) return fail(r); return pendMsg(r, `ให้ ${n} แต้ม ${u}`); }
    if ((m = /ปิดตั๋ว\s*(TK-?\w+|\w+-\w+)/i.exec(t))) { const r = call("close_ticket", { code: m[1] }); if (r.error) return fail(r); return done(`✅ ปิดตั๋ว ${m[1]} แล้ว`); }
    if ((m = /ออเดอร์\s*((?:ORD|OD)-?\w+)/i.exec(t))) { const r = call("order_detail", { code: m[1] }); if (r.error) return fail(r); const o = r.out; return done(`🧾 ${o.code} โดย ${o.user} ยอด ${fm(o.total)} (คืน ${fm(o.refunded)}) สถานะ ${o.status}\n${o.items.map((i) => `• ${i.product_name} ${fm(i.unit_price)}${i.refunded ? " (คืนแล้ว)" : ""}`).join("\n")}`); }
  }

  // ---- products ----
  if ((m = /(?:ลบ|เอาออก)สินค้า\s*(.+)/.exec(t))) {
    const hits = findProducts(m[1], 5);
    if (!hits.length) return done(`ไม่พบสินค้าที่ชื่อคล้าย "${m[1]}" ครับ`);
    if (hits.length > 1 && hits[0].name.toLowerCase() !== m[1].trim().toLowerCase()) return done("พบหลายรายการ ระบุให้ชัดเจนขึ้นครับ:\n" + hits.map((h) => `• #${h.id} ${h.name}`).join("\n"));
    const r = call("delete_product", { productId: hits[0].id }); if (r.error) return fail(r);
    return pendMsg(r, `ลบสินค้า ${hits[0].name}`);
  }
  if ((m = /(?:ลดราคา|โปรโมชั่น|แฟลชเซล|flash\s*sale)\s*(.+?)\s+([\d.]+)\s*%(?:.*?(\d+)\s*(ชั่วโมง|ชม|วัน))?/i.exec(t))) {
    const hrs = m[3] ? N(m[3]) * (m[4] === "วัน" ? 24 : 1) : undefined;
    const r = call("set_sale", { product: m[1], percentOff: N(m[2]), hours: hrs }); if (r.error) return fail(r);
    return done(`✅ ตั้งโปรโมชั่น "${r.out.name}" ลด ${m[2]}% เหลือ ${baht(r.out.finalPrice)}${hrs ? ` นาน ${hrs} ชั่วโมง` : ""}`);
  }
  if ((m = /ยกเลิก(?:โปร|โปรโมชั่น|ลดราคา)\s*(.+)/.exec(t))) {
    const r = call("set_sale", { product: m[1], percentOff: 0 }); if (r.error) return fail(r);
    return done(`✅ ยกเลิกโปรโมชั่น "${r.out.name}" แล้ว`);
  }
  if ((m = /(?:แก้|ปรับ|เปลี่ยน)ราคา\s*(.+?)\s*(?:เป็น|=)\s*([\d,]+(?:\.\d+)?)/.exec(t))) {
    const r = call("update_product", { product: m[1], price: N(m[2]) }); if (r.error) return fail(r);
    return done(`✅ ปรับราคา "${r.out.name}" เป็น ${baht(r.out.price)}`);
  }
  if ((m = /(?:เพิ่ม|สร้าง)สินค้า\s*(.+?)\s*ราคา\s*([\d,]+(?:\.\d+)?)(?:\s*บาท)?(?:\s*ต้นทุน\s*([\d,]+))?(?:\s*หมวด(?:หมู่)?\s*(.+?))?\s*$/s.exec(t.split("\n")[0]))) {
    const lines = t.split("\n").slice(1).map((s) => s.trim()).filter(Boolean);
    const r = call("create_product", { name: m[1], price: N(m[2]), cost: m[3] ? N(m[3]) : 0, categoryName: m[4], stockLines: lines.length ? lines : undefined }); if (r.error) return fail(r);
    return done(`✅ เพิ่มสินค้า "${m[1]}" ราคา ${baht(m[2])} (id #${r.out.id})${r.out.stock ? ` พร้อมสต็อก ${r.out.stock.added} ชิ้น` : " — ยังไม่มีสต็อก พิมพ์ \"เติมสต็อก " + m[1] + ":\" ตามด้วยรหัสบรรทัดละชิ้น"}`);
  }
  if ((m = /(?:เติม|เพิ่ม)สต็อก\s*(.+?)\s*[:：]\s*\n?([\s\S]+)/.exec(t))) {
    const lines = m[2].split("\n").map((s) => s.trim()).filter(Boolean);
    const r = call("add_stock", { product: m[1].trim(), lines }); if (r.error) return fail(r);
    return done(`✅ เติมสต็อกแล้ว +${r.out.added} ชิ้น (ซ้ำ ${r.out.duplicates}) คงเหลือ ${r.out.total} ชิ้น`);
  }
  if ((m = /(?:ค้นหา|หา|ดู)สินค้า\s*(.*)/.exec(t)) || /^สินค้า/.test(t)) {
    const r = call("find_products", { query: (m && m[1]) || "" }); if (r.error) return fail(r);
    return done(r.out.length ? "📦 สินค้า:\n" + r.out.map((p) => `• #${p.id} ${p.name} — ${baht(p.finalPrice)} | สต็อก ${p.stock} | ขายแล้ว ${p.sold}${p.active ? "" : " (ปิดขาย)"}`).join("\n") : "ไม่พบสินค้าครับ");
  }
  if ((m = /(?:เพิ่ม|สร้าง)หมวด(?:หมู่)?\s*(.+)/.exec(t))) {
    const r = call("create_category", { name: m[1] }); if (r.error) return fail(r);
    return done(`✅ สร้างหมวดหมู่ "${m[1]}" แล้ว`);
  }

  return done("ผมยังไม่เข้าใจคำสั่งนี้ในโหมด Local ครับ\n\n" + HELP + "\n\n💡 ต่อ API ของ Claude / GPT / Gemini ที่แท็บ \"ตั้งค่า AI\" เพื่อสั่งงานด้วยภาษาธรรมชาติแบบอิสระ");
}

const HELP = `ตัวอย่างคำสั่งที่ใช้ได้ทันที (ไม่ต้องมี API Key):
📊 "วิเคราะห์ยอดขาย 7 วัน" · "สต็อกใกล้หมด" · "ลูกค้าดีเด่น"
📦 "เพิ่มสินค้า ไอดี Valorant Ascendant ราคา 590 ต้นทุน 400 หมวด FPS" · "แก้ราคา Starter เป็น 249" · "ลดราคา Gift Code 15% 24 ชั่วโมง"
📥 "เติมสต็อก Starter:" แล้วขึ้นบรรทัดใหม่วางรหัสบรรทัดละชิ้น
🎟️ "สร้างโค้ดส่วนลด 15% ชื่อ SAVE15 50 สิทธิ์ หมดอายุ 7 วัน" · "สร้างกิ๊ฟโค้ด 50 บาท 5 โค้ด"
💳 "แสดงเติมเงินรอตรวจ" · "อนุมัติสลิปทั้งหมด" · "อนุมัติ TOP-XXXX"
👥 "ค้นหาสมาชิก alice" · "เพิ่มเครดิต alice 100" · "แจกเครดิตทุกคน 20 บาท" · "แบน bob"
🎫 "ตั๋วที่ยังเปิด" · "รีวิวล่าสุด" · "คืนเงิน ORD-XXXX"
⚙️ "ตั้งประกาศเป็น ..." · "เปลี่ยนชื่อร้านเป็น ..." · "เปลี่ยนสีหลักเป็นสีม่วง" · "ปิดปรับปรุงร้าน"
📈 "ยอดขายแยกตามหมวด" · "สินค้าทำกำไรสูงสุด" · "ช่วงเวลาที่ขายดี" · "แบ่งกลุ่มลูกค้า" · "สินค้าขายไม่ออก" · "สินค้าที่ควรเติมสต็อก" · "สินค้ากำไรต่ำ" · "สรุปเช้า" · "สรุปงานค้าง"
🗂️ "โครงสร้างหมวดหมู่" · "สร้างหมวดย่อย X ใน Y" · "ย้ายสินค้าทั้งหมวด X ไป Y" · "ลดราคา 10% ทั้งหมวด X นาน 24 ชม." · "ขึ้นราคา 5% ทั้งหมวด X" · "ยกเลิกโปรโมชั่นทั้งหมด" · "เติมคำอธิบายสินค้าที่ยังว่าง"
🛠️ "ตรวจความปลอดภัย" · "สุขภาพระบบ" · "สำรองข้อมูลตอนนี้" · "ตั้งป๊อปอัป: ..." · "เปิด/ปิดระบบสุ่ม" · "ปลดแบน user" · "ให้แต้ม user 50"
(คำสั่งที่เกี่ยวกับเงิน/ลบข้อมูล จะรอให้คุณกดยืนยันก่อนเสมอ)`;

// ---------- templates (used when no LLM) ----------
function template(kind, ctx, site) {
  switch (kind) {
    case "product_description": return `${ctx.name || "สินค้า"} ส่งรหัสอัตโนมัติทันทีหลังชำระเงิน ตรวจสอบก่อนจำหน่ายทุกชิ้น${ctx.notes ? " " + ctx.notes + " " : " "}มีระบบรับประกันและแจ้งเคลมได้ผ่านหน้าประวัติการสั่งซื้อ`;
    case "product_title": return [ctx.name, `${ctx.name} (ส่งอัตโนมัติ 24 ชม.)`, `${ctx.name} | รับประกัน พร้อมเล่น`].filter(Boolean).join("\n");
    case "ticket_reply": return `สวัสดีครับ ขอบคุณที่แจ้งเรื่อง "${ctx.subject || "ปัญหา"}" ทางร้านรับเรื่องแล้ว ${ctx.hint || "กำลังตรวจสอบและจะแจ้งผลให้ทราบโดยเร็วที่สุด"} หากมีรายละเอียดหรือคลิปหลักฐานเพิ่มเติม ส่งต่อในตั๋วนี้ได้เลยครับ`;
    case "announcement": return `🔥 ${ctx.topic || "โปรโมชั่นพิเศษ"} ที่ ${site.storeName} — ส่งรหัสอัตโนมัติ 24 ชม.`;
    case "review_reply": return Number(ctx.rating) >= 4 ? "ขอบคุณที่ไว้วางใจและรีวิวนะครับ ยินดีให้บริการเสมอครับ" : "ขออภัยในความไม่สะดวกครับ ทางร้านขอรับเรื่องไปตรวจสอบ รบกวนเปิดตั๋วแจ้งปัญหาเพื่อให้ช่วยดูแลต่อได้เลยครับ";
    case "banner_copy": return `${ctx.topic || "โปรโมชั่นประจำสัปดาห์"}\nส่งรหัสอัตโนมัติ 24 ชั่วโมง ปลอดภัย รับประกันทุกออเดอร์`;
    default: return "";
  }
}

// ---------- customer assistant (keyword mode) ----------
function searchCatalog(text, limit = 5) {
  const stop = /(ราคา|เท่าไหร่|เท่าไร|มี|ไหม|หรือเปล่า|อยากได้|ขอ|หน่อย|ครับ|ค่ะ|คะ|สินค้า|ซื้อ|ขาย|ร้าน|แนะนำ|ตัว|อัน|ใช่|รหัส)/g;
  const tokens = text.toLowerCase().replace(stop, " ").split(/[\s,.?!]+/).filter((x) => x.length >= 2);
  const rows = q.all("SELECT * FROM products WHERE active=1");
  const scored = rows.map((p) => {
    const hay = (p.name + " " + p.tags + " " + p.description).toLowerCase();
    return { p, score: tokens.reduce((s, t) => s + (hay.includes(t) ? (p.name.toLowerCase().includes(t) ? 2 : 1) : 0), 0) };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || b.p.sold_count - a.p.sold_count).slice(0, limit);
  const list = scored.length ? scored.map((x) => x.p) : (/(แนะนำ|ขายดี|ยอดนิยม|มีอะไร)/.test(text) ? q.all("SELECT * FROM products WHERE active=1 ORDER BY sold_count DESC, featured DESC LIMIT ?", limit) : []);
  return list.map(S.publicProduct);
}
function assistant(message, matches, site) {
  const m = message.toLowerCase();
  if (/(เติมเงิน|โอน|พร้อมเพย์|promptpay|อั่งเปา|truemoney)/i.test(m)) return { reply: `เติมเงินได้ที่เมนู "เติมเงิน" ครับ รองรับ ${site.bank.promptpayEnabled ? "PromptPay (สแกน QR + แนบสลิป) " : ""}${site.truemoney.enabled ? "TrueMoney อั่งเปา " : ""}และกิ๊ฟโค้ด เครดิตเข้าทันทีเมื่อระบบตรวจสอบผ่านครับ` };
  if (/(เคลม|ใช้ไม่ได้|ไม่ได้|เสีย|ปัญหา|คืนเงิน|รับประกัน)/.test(m)) return { reply: 'หากรหัสมีปัญหา ไปที่ "ประวัติการสั่งซื้อ" แล้วกดปุ่ม "แจ้งปัญหา/เคลม" ที่รายการนั้นภายในระยะเวลารับประกัน แอดมินจะตรวจสอบและเปลี่ยนรหัสหรือคืนเครดิตให้ครับ' };
  if (/(ส่ง|ได้เมื่อไหร่|นานไหม|อัตโนมัติ)/.test(m)) return { reply: 'ระบบส่งรหัสอัตโนมัติทันทีหลังกดซื้อ ดูรหัสได้ที่หน้า "ประวัติการสั่งซื้อ" ตลอดเวลาครับ' };
  if (/(ส่วนลด|คูปอง|โปร|ถูกลง)/.test(m)) return { reply: `ตอนนี้มีโปรโมชั่นให้ติดตามที่หน้าแรก และมีระบบเช็คอินรายวัน สุ่มรางวัล รวมถึงส่วนลดตามระดับสมาชิกครับ${matches.some((p) => p.onSale) ? " สินค้าที่กำลังลดราคาแสดงด้านล่างครับ" : ""}` };
  if (matches.length) {
    const inStock = matches.filter((p) => p.stock > 0);
    return { reply: inStock.length ? `พบ ${matches.length} รายการที่เกี่ยวข้องครับ ${inStock[0].name} ราคา ฿${inStock[0].finalPrice} (เหลือ ${inStock[0].stock} ชิ้น) กดที่การ์ดด้านล่างเพื่อดูรายละเอียดได้เลยครับ` : "สินค้าที่ตรงกับที่ถามตอนนี้หมดสต็อกครับ กดปุ่ม \"แจ้งเตือนเมื่อมีของ\" ในหน้าสินค้าได้เลย" };
  }
  const faq = q.all("SELECT question,answer FROM faqs").find((f) => f.question.split(/\s+/).some((w) => w.length > 3 && m.includes(w.toLowerCase())));
  if (faq) return { reply: faq.answer };
  return { reply: "ขออภัยครับ ผมยังไม่แน่ใจคำตอบ ลองบอกชื่อเกมหรือสินค้าที่สนใจ หรือเปิดตั๋วที่เมนู \"แจ้งปัญหา\" เพื่อคุยกับแอดมินได้เลยครับ" };
}

module.exports = { handle, template, searchCatalog, assistant, HELP };
