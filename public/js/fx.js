// Water-splash click effect, top progress bar and splash-screen control. No dependencies.
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TARGETS = ".btn,.pcard,.chip,.icon-btn,.cat-tile,.tab,.nav a,.preset,.rank,button[data-act],a.card";

function splash(x, y, host) {
  const r = host.getBoundingClientRect();
  const ring = document.createElement("span"); ring.className = "fx-ring";
  const size = Math.max(r.width, r.height) * 1.6;
  ring.style.setProperty("--s", size + "px");
  ring.style.left = x - r.left + "px"; ring.style.top = y - r.top + "px";
  host.classList.add("fx-host"); host.appendChild(ring);
  setTimeout(() => ring.remove(), 700);
  // droplets fly out in the page layer so they aren't clipped by overflow:hidden
  const layer = document.getElementById("fx-layer") || Object.assign(document.body.appendChild(document.createElement("div")), { id: "fx-layer" });
  const n = 9 + Math.floor(Math.random() * 5);
  for (let i = 0; i < n; i++) {
    const d = document.createElement("i"); d.className = "fx-drop";
    const ang = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.6, dist = 26 + Math.random() * 46, sz = 4 + Math.random() * 7;
    d.style.setProperty("--dx", Math.cos(ang) * dist + "px");
    d.style.setProperty("--dy", Math.sin(ang) * dist - 14 + "px"); // slight upward bias, then gravity in CSS
    d.style.setProperty("--sz", sz + "px");
    d.style.left = x + "px"; d.style.top = y + "px";
    layer.appendChild(d); setTimeout(() => d.remove(), 760);
  }
}
if (!reduce) {
  document.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    const host = e.target.closest?.(TARGETS); if (!host || host.disabled) return;
    splash(e.clientX, e.clientY, host);
  }, { passive: true });
}

// ---- top progress bar (route changes / slow requests)
let bar, timer, pct = 0;
function ensureBar() { return bar || (bar = Object.assign(document.body.appendChild(document.createElement("div")), { id: "topbar" })); }
export function progressStart() { ensureBar(); clearInterval(timer); pct = 8; bar.style.setProperty("--p", pct + "%"); bar.classList.add("on"); timer = setInterval(() => { pct += (92 - pct) * 0.12; bar.style.setProperty("--p", pct + "%"); }, 160); }
export function progressDone() { if (!bar) return; clearInterval(timer); bar.style.setProperty("--p", "100%"); setTimeout(() => { bar.classList.remove("on"); bar.style.setProperty("--p", "0%"); }, 260); }

// ---- splash screen
export function hideSplash() {
  const el = document.getElementById("splash"); if (!el) return;
  el.classList.add("out"); setTimeout(() => el.remove(), 600);
}
