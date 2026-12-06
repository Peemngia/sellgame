"use strict";
// Provider adapters. Everything is converted from/to one neutral message format:
//   { role: "user"|"assistant"|"tool", content, toolCalls?: [{id,name,args}], toolCallId?, name? }
const { bad } = require("../util");

const PROVIDERS = {
  local:      { name: "Smart Local (ไม่ต้องใช้ API Key)", kind: "local" },
  anthropic:  { name: "Anthropic Claude", kind: "anthropic", base: "https://api.anthropic.com", defaultModel: "claude-sonnet-4-5" },
  openai:     { name: "OpenAI", kind: "openai", base: "https://api.openai.com/v1", defaultModel: "gpt-4o-mini" },
  gemini:     { name: "Google Gemini", kind: "gemini", base: "https://generativelanguage.googleapis.com", defaultModel: "gemini-2.5-flash" },
  groq:       { name: "Groq", kind: "openai", base: "https://api.groq.com/openai/v1", defaultModel: "llama-3.3-70b-versatile" },
  openrouter: { name: "OpenRouter", kind: "openai", base: "https://openrouter.ai/api/v1", defaultModel: "openai/gpt-4o-mini" },
  custom:     { name: "Custom (OpenAI-compatible: Ollama, DeepSeek, Typhoon, LM Studio ...)", kind: "openai", base: "", defaultModel: "" },
};

async function http(url, opts, label) {
  let r;
  try { r = await fetch(url, { ...opts, signal: AbortSignal.timeout(opts.timeout || 60000) }); }
  catch (e) { throw bad(`เชื่อมต่อ ${label} ไม่ได้: ${e.cause?.code || e.message}`); }
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { j = null; }
  if (!r.ok) {
    const msg = j?.error?.message || j?.error?.error?.message || j?.message || (typeof j?.error === "string" ? j.error : "") || text.slice(0, 200);
    throw bad(`${label} ตอบกลับผิดพลาด (${r.status}): ${msg}`);
  }
  if (!j) throw bad(`${label} ตอบกลับไม่ใช่ JSON`);
  return j;
}

const trimBase = (b) => String(b || "").replace(/\/+$/, "");
function resolve(cfg) {
  const p = PROVIDERS[cfg.provider];
  if (!p || p.kind === "local") throw bad("ยังไม่ได้เลือกค่าย AI");
  const base = trimBase(cfg.baseUrl || p.base);
  if (!base) throw bad("กรุณาใส่ Base URL สำหรับ Custom provider");
  if (cfg.provider !== "custom" || !/^https?:\/\//.test(base)) { if (!/^https?:\/\//.test(base)) throw bad("Base URL ไม่ถูกต้อง"); }
  if (!cfg.apiKey && !(cfg.provider === "custom")) throw bad("ยังไม่ได้ตั้งค่า API Key ของ " + p.name);
  return { p, base };
}

// ----- OpenAI-compatible -----
function toOpenAI(system, messages) {
  const out = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user") out.push({ role: "user", content: m.content });
    else if (m.role === "assistant") {
      const o = { role: "assistant", content: m.content || null };
      if (m.toolCalls?.length) o.tool_calls = m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args || {}) } }));
      out.push(o);
    } else if (m.role === "tool") out.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
  }
  return out;
}
async function chatOpenAI(cfg, { system, messages, tools, maxTokens }) {
  const { base } = resolve(cfg);
  const body = { model: cfg.model, messages: toOpenAI(system, messages), max_tokens: maxTokens || 1500 };
  if (tools?.length) body.tools = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
  if (cfg.provider === "openai" && /^(o\d|gpt-5)/.test(cfg.model)) { delete body.max_tokens; body.max_completion_tokens = maxTokens || 1500; }
  const j = await http(`${base}/chat/completions`, {
    method: "POST", headers: { "Content-Type": "application/json", ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) }, body: JSON.stringify(body),
  }, "OpenAI-compatible API");
  const msg = j.choices?.[0]?.message;
  if (!msg) throw bad("AI ไม่ได้ส่งคำตอบกลับมา");
  const toolCalls = (msg.tool_calls || []).map((c) => {
    let args = {}; try { args = JSON.parse(c.function.arguments || "{}"); } catch {}
    return { id: c.id, name: c.function.name, args };
  });
  return { text: msg.content || "", toolCalls };
}

// ----- Anthropic -----
function toAnthropic(messages) {
  const out = [];
  const push = (role, block) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(block); else out.push({ role, content: [block] });
  };
  for (const m of messages) {
    if (m.role === "user") push("user", { type: "text", text: m.content });
    else if (m.role === "assistant") {
      if (m.content) push("assistant", { type: "text", text: m.content });
      for (const c of m.toolCalls || []) push("assistant", { type: "tool_use", id: c.id, name: c.name, input: c.args || {} });
    } else if (m.role === "tool") push("user", { type: "tool_result", tool_use_id: m.toolCallId, content: m.content });
  }
  return out;
}
async function chatAnthropic(cfg, { system, messages, tools, maxTokens }) {
  const { base } = resolve(cfg);
  const body = { model: cfg.model, max_tokens: maxTokens || 1500, system, messages: toAnthropic(messages) };
  if (tools?.length) body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  const j = await http(`${base}/v1/messages`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01" }, body: JSON.stringify(body),
  }, "Anthropic API");
  let text = ""; const toolCalls = [];
  for (const b of j.content || []) {
    if (b.type === "text") text += b.text;
    else if (b.type === "tool_use") toolCalls.push({ id: b.id, name: b.name, args: b.input || {} });
  }
  return { text, toolCalls };
}

// ----- Gemini -----
function geminiSchema(s) {
  if (!s || typeof s !== "object") return s;
  const o = {};
  if (s.type) o.type = String(s.type).toUpperCase();
  if (s.description) o.description = s.description;
  if (s.enum) o.enum = s.enum;
  if (s.required) o.required = s.required;
  if (s.properties) o.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, geminiSchema(v)]));
  if (s.items) o.items = geminiSchema(s.items);
  return o;
}
function toGemini(messages) {
  const out = [];
  const push = (role, part) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.parts.push(part); else out.push({ role, parts: [part] });
  };
  for (const m of messages) {
    if (m.role === "user") push("user", { text: m.content });
    else if (m.role === "assistant") {
      if (m.content) push("model", { text: m.content });
      for (const c of m.toolCalls || []) push("model", { functionCall: { name: c.name, args: c.args || {} } });
    } else if (m.role === "tool") {
      let resp; try { resp = JSON.parse(m.content); } catch { resp = { result: m.content }; }
      push("user", { functionResponse: { name: m.name, response: Array.isArray(resp) || typeof resp !== "object" ? { result: resp } : resp } });
    }
  }
  return out;
}
async function chatGemini(cfg, { system, messages, tools, maxTokens }) {
  const { base } = resolve(cfg);
  const body = { systemInstruction: { parts: [{ text: system }] }, contents: toGemini(messages), generationConfig: { maxOutputTokens: maxTokens || 1500 } };
  if (tools?.length) body.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: geminiSchema(t.parameters) })) }];
  const j = await http(`${base}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey }, body: JSON.stringify(body),
  }, "Gemini API");
  const parts = j.candidates?.[0]?.content?.parts || [];
  let text = ""; const toolCalls = [];
  parts.forEach((p, i) => {
    if (p.text) text += p.text;
    if (p.functionCall) toolCalls.push({ id: `g${Date.now()}_${i}`, name: p.functionCall.name, args: p.functionCall.args || {} });
  });
  if (!parts.length && j.promptFeedback?.blockReason) throw bad("Gemini ปฏิเสธคำขอ: " + j.promptFeedback.blockReason);
  return { text, toolCalls };
}

async function chat(cfg, req) {
  const kind = PROVIDERS[cfg.provider]?.kind;
  if (!cfg.model) throw bad("ยังไม่ได้เลือกโมเดล กรุณากด 'โหลดรายชื่อโมเดล' แล้วเลือก");
  if (kind === "anthropic") return chatAnthropic(cfg, req);
  if (kind === "gemini") return chatGemini(cfg, req);
  if (kind === "openai") return chatOpenAI(cfg, req);
  throw bad("ยังไม่ได้เลือกค่าย AI");
}

async function listModels(cfg) {
  const { p, base } = resolve(cfg);
  if (p.kind === "anthropic") {
    const j = await http(`${base}/v1/models?limit=100`, { headers: { "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01" } }, "Anthropic API");
    return (j.data || []).map((m) => m.id);
  }
  if (p.kind === "gemini") {
    const j = await http(`${base}/v1beta/models?pageSize=200`, { headers: { "x-goog-api-key": cfg.apiKey } }, "Gemini API");
    return (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => m.name.replace(/^models\//, ""));
  }
  const j = await http(`${base}/models`, { headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {} }, "OpenAI-compatible API");
  let ids = (j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean);
  if (cfg.provider === "openai") ids = ids.filter((id) => /^(gpt-|o\d|chatgpt)/.test(id) && !/(audio|realtime|transcribe|tts|image|embedding|search|moderation)/.test(id));
  return ids.sort();
}

module.exports = { PROVIDERS, chat, listModels };
