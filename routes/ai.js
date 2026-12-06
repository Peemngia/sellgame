"use strict";
const { q, getSecrets, getSite } = require("../lib/db");
const { api } = require("../lib/router");
const agent = require("../lib/ai/agent");
const { TOOLS } = require("../lib/ai/tools");
const { bad, rateLimit, str, int, clientIp } = require("../lib/util");
const { PROVIDERS } = require("../lib/ai/providers");

const admin = { auth: "admin" };

api.get("/api/admin/ai/config", admin, () => agent.publicConfig());
api.put("/api/admin/ai/config", admin, ({ body }) => { agent.saveConfig(body); return agent.publicConfig(); });

api.post("/api/admin/ai/models", admin, async ({ body }) => {
  rateLimit("ai-models", 30, 60e3);
  const provider = body.provider || agent.config().provider;
  if (!PROVIDERS[provider] || provider === "local") throw bad("เลือกค่าย AI ก่อน");
  const saved = (getSecrets().aiKeys || {})[provider] || "";
  const key = body.apiKey && !String(body.apiKey).startsWith("••••") ? String(body.apiKey).trim() : saved;
  const models = await agent.listModels({ provider, apiKey: key, baseUrl: body.baseUrl !== undefined ? str(body.baseUrl, 300) : getSite().ai.baseUrl });
  if (!models.length) throw bad("ไม่พบโมเดลที่ใช้งานได้ ตรวจสอบ API Key/สิทธิ์");
  return { models };
});

api.post("/api/admin/ai/test", admin, async () => {
  if (!agent.llmReady()) throw bad("ยังตั้งค่าไม่ครบ (ค่าย/โมเดล/API Key)");
  const t0 = Date.now();
  const r = await agent.chat(agent.config(), { system: "ตอบสั้นที่สุด", messages: [{ role: "user", content: 'ตอบคำว่า "พร้อมใช้งาน" เท่านั้น' }], maxTokens: 30 });
  return { ok: true, reply: r.text.slice(0, 100), ms: Date.now() - t0 };
});

api.post("/api/admin/ai/chat", admin, async ({ user, body }) => {
  rateLimit("ai-chat:" + user.id, 40, 60e3);
  return agent.converse(user, body.message);
});

api.get("/api/admin/ai/history", admin, ({ user }) => ({
  messages: q.all("SELECT id,role,content,meta,created_at FROM ai_messages WHERE admin_id=? ORDER BY id DESC LIMIT 40", user.id).reverse().map((m) => ({ ...m, meta: JSON.parse(m.meta || "{}") })),
  pending: q.all("SELECT id,tool,summary,args,created_at FROM ai_actions WHERE admin_id=? AND status='pending' ORDER BY id DESC LIMIT 20", user.id).map((a) => ({ ...a, args: JSON.parse(a.args) })),
  recent: q.all("SELECT id,tool,summary,status,result,created_at FROM ai_actions WHERE admin_id=? AND status<>'pending' ORDER BY id DESC LIMIT 10", user.id),
}));
api.del("/api/admin/ai/history", admin, ({ user }) => { q.run("DELETE FROM ai_messages WHERE admin_id=?", user.id); q.run("UPDATE ai_actions SET status='cancelled' WHERE admin_id=? AND status='pending'", user.id); return { ok: true }; });

api.post("/api/admin/ai/actions/:id/confirm", admin, ({ user, params }) => agent.confirmAction(int(params.id), user, true));
api.post("/api/admin/ai/actions/:id/cancel", admin, ({ user, params }) => agent.confirmAction(int(params.id), user, false));

api.get("/api/admin/ai/insights", admin, async () => agent.insights());
api.post("/api/admin/ai/generate", { auth: "staff" }, async ({ user, body }) => { rateLimit("ai-gen:" + user.id, 30, 60e3); return agent.generate(body.kind, body.context); });
api.get("/api/admin/ai/tools", admin, () => ({ tools: TOOLS.map((t) => ({ name: t.name, description: t.description, danger: !!(t.danger || t.dangerIf), readonly: !!t.readonly })) }));

// public shopping assistant
api.post("/api/assistant", async ({ body, ip }) => {
  const site = getSite();
  if (!site.features.assistant || !site.ai.assistantEnabled) throw bad("ผู้ช่วย AI ปิดใช้งานอยู่");
  rateLimit("assist:" + ip, 12, 60e3);
  rateLimit("assist-h:" + ip, 80, 3600e3);
  return agent.assistantReply(body.message, body.history);
});

module.exports = {};
