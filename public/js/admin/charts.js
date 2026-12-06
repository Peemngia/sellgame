import { raw as __raw } from "../lib.js";
import { esc } from "../lib.js";
const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(Math.round(n)));
const nice = (max) => { if (max <= 0) return 10; const p = Math.pow(10, Math.floor(Math.log10(max))); const f = max / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };

// series: [{ name, color, values: number[], type: "bar"|"line" }], labels: string[]
function _chartSvg(labels, series, { h = 220 } = {}) {
  const W = 800, H = h, L = 38, R = 10, T = 10, B = 24, w = W - L - R, ht = H - T - B;
  const max = nice(Math.max(1, ...series.flatMap((s) => s.values)));
  const n = labels.length, step = w / Math.max(1, n);
  const y = (v) => T + ht - (v / max) * ht;
  let g = "";
  for (let i = 0; i <= 4; i++) { const v = (max / 4) * i, yy = y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="var(--border)"/><text x="${L - 6}" y="${yy + 3}" text-anchor="end">${fmt(v)}</text>`; }
  let bars = "", lines = "";
  const bs = series.filter((s) => s.type !== "line"), bw = Math.max(2, Math.min(28, (step * 0.7) / Math.max(1, bs.length)));
  bs.forEach((s, si) => s.values.forEach((v, i) => { const x = L + step * i + (step - bw * bs.length) / 2 + bw * si; bars += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${Math.max(0, T + ht - y(v))}" rx="2" fill="${s.color}"><title>${esc(labels[i])} · ${esc(s.name)}: ${Number(v).toLocaleString("th-TH")}</title></rect>`; }));
  series.filter((s) => s.type === "line").forEach((s) => {
    const pts = s.values.map((v, i) => `${L + step * i + step / 2},${y(v)}`);
    lines += `<polyline points="${pts.join(" ")}" fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>` + s.values.map((v, i) => `<circle cx="${L + step * i + step / 2}" cy="${y(v)}" r="3" fill="${s.color}"><title>${esc(labels[i])} · ${esc(s.name)}: ${Number(v).toLocaleString("th-TH")}</title></circle>`).join("");
  });
  const every = Math.ceil(n / 8);
  const xl = labels.map((l, i) => (i % every === 0 ? `<text x="${L + step * i + step / 2}" y="${H - 6}" text-anchor="middle">${esc(l)}</text>` : "")).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="กราฟ">${g}${bars}${lines}${xl}</svg>`;
}
function _legend(series) { return `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>`; }
function _hbars(items, { color = "var(--accent)", fmtv = (v) => v } = {}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return items.map((i) => `<div style="margin:10px 0"><div class="row between small"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:70%">${esc(i.label)}</span><b>${esc(fmtv(i.value))}</b></div><div class="progress" style="margin-top:4px"><i style="width:${(i.value / max) * 100}%;background:${i.color || color}"></i></div></div>`).join("");
}

export const chartSvg = (...a) => __raw(_chartSvg(...a));
export const legend = (...a) => __raw(_legend(...a));
export const hbars = (...a) => __raw(_hbars(...a));
