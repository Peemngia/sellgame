const routes = [];
let hooks = { before: null, after: null };
import { progressStart, progressDone } from "./fx.js";
export const setHooks = (h) => Object.assign(hooks, h);
export function route(pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp("^" + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }).replace(/\*$/, "(.*)") + "/?$");
  routes.push({ re, keys, handler, opts, pattern });
}
export const current = { path: "/", query: {}, params: {}, opts: {} };
let seq = 0;
export async function render() {
  const my = ++seq;
  const url = new URL(location.href);
  let hit = null;
  for (const r of routes) { const m = r.re.exec(url.pathname); if (m) { hit = { r, m }; break; } }
  if (!hit) hit = { r: routes.find((r) => r.pattern === "/404"), m: [] };
  const params = {}; hit.r.keys.forEach((k, i) => (params[k] = decodeURIComponent(hit.m[i + 1])));
  Object.assign(current, { path: url.pathname, query: Object.fromEntries(url.searchParams), params, opts: hit.r.opts });
  if (hooks.before) { const stop = await hooks.before(hit.r.opts); if (stop) return; }
  if (my !== seq) return;
  window.scrollTo({ top: 0 });
  progressStart();
  try { await hit.r.handler({ params, query: current.query, isStale: () => my !== seq }); } finally { if (my === seq) progressDone(); }
  if (hooks.after) hooks.after(hit.r.opts);
  window.dispatchEvent(new CustomEvent("gh:route", { detail: { path: url.pathname, params } }));
}
export function navigate(path, { replace = false } = {}) {
  if (path === location.pathname + location.search) return render();
  history[replace ? "replaceState" : "pushState"]({}, "", path);
  return render();
}
document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const a = e.target.closest("a[href]");
  if (!a || a.target === "_blank" || a.hasAttribute("download") || a.dataset.act) return;
  const href = a.getAttribute("href");
  if (!href || !href.startsWith("/") || href.startsWith("//") || href.startsWith("/api/") || href.startsWith("/uploads/")) return;
  e.preventDefault(); navigate(href);
});
window.addEventListener("popstate", render);
