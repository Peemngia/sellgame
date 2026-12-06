"use strict";
// Realtime (SSE) + outbound notifications (Discord / Telegram) + in-app notifications.
const { q, getSite, getSecrets } = require("./db");

const clients = new Set(); // { res, userId, role }

function addClient(res, userId, role) {
  const c = { res, userId, role };
  clients.add(c);
  res.on("close", () => clients.delete(c));
  return c;
}
function send(c, event, data) {
  try { c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch {}
}
const emitPublic = (event, data) => clients.forEach((c) => send(c, event, data));
const emitUser = (userId, event, data) => clients.forEach((c) => c.userId === userId && send(c, event, data));
const emitStaff = (event, data) => clients.forEach((c) => (c.role === "admin" || c.role === "staff") && send(c, event, data));
setInterval(() => clients.forEach((c) => { try { c.res.write(": ping\n\n"); } catch {} }), 25000).unref();

function notify(userId, title, body = "", kind = "info", link = "") {
  const r = q.run("INSERT INTO notifications(user_id,title,body,kind,link) VALUES(?,?,?,?,?)", userId, title, body, kind, link);
  emitUser(userId, "notification", { id: r.id, title, body, kind, link });
}

async function post(url, body, target, event) {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    q.run("INSERT INTO webhook_logs(target,event,ok,detail) VALUES(?,?,?,?)", target, event, r.ok ? 1 : 0, `HTTP ${r.status}`);
    return r.ok;
  } catch (e) {
    q.run("INSERT INTO webhook_logs(target,event,ok,detail) VALUES(?,?,0,?)", target, event, String(e.message).slice(0, 200));
    return false;
  }
}

// Fire-and-forget admin alert to Discord + Telegram. `flag` is a key of site.notify.
function alertAdmin(flag, title, lines = [], color = 0x6366f1, extra = {}) {
  const site = getSite();
  if (flag && site.notify && site.notify[flag] === false) return Promise.resolve();
  const s = getSecrets();
  const jobs = [];
  const text = lines.join("\n");
  if (s.discordWebhook && /^https:\/\/(?:[\w-]+\.)?discord(?:app)?\.com\/api\/webhooks\//.test(s.discordWebhook)) {
    jobs.push(post(s.discordWebhook, { username: site.storeName, embeds: [{ title, description: text, color, timestamp: new Date().toISOString(), ...(extra.url ? { url: extra.url } : {}), ...(extra.image ? { image: { url: extra.image } } : {}) }] }, "discord", flag || "alert"));
  }
  if (s.telegramBotToken && s.telegramChatId) {
    jobs.push(post(`https://api.telegram.org/bot${s.telegramBotToken}/sendMessage`, { chat_id: s.telegramChatId, text: `${title}\n${text}` }, "telegram", flag || "alert"));
  }
  return Promise.allSettled(jobs);
}

module.exports = { addClient, emitPublic, emitUser, emitStaff, notify, alertAdmin };
