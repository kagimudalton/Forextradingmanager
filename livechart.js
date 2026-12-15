/* livechart.js — candlestick monitor on the Live Bot window.
   Draws the selected symbol's candles on a canvas and overlays the bot's own
   entry / stop-loss / take-profit lines. Candles come from GET /tools/rates
   (refreshed every 10s); the overlays follow the 3s /bot/live snapshot. */

const LC = {
  tf: "M15", symbol: null, picked: false, candles: [], busy: false, lastFetch: 0,
  hover: null, sig: "", W: 0, H: 0, dpr: 1,
};
const LC_DEFAULTS = ["EURUSD", "XAUUSD", "GBPUSD", "USDJPY"];
const LC_UP = "#4ADE80", LC_DOWN = "#F87171", LC_BLUE = "#60A5FA";

const lcEl = (id) => document.getElementById(id);
const lcDigits = (p) => (p >= 500 ? 2 : p >= 50 ? 3 : 5);
const lcFmt = (p, ref) => (p == null ? "—" : Number(p).toFixed(lcDigits(ref ?? p)));

function lcSymbols() {
  const s = (typeof lbSnap !== "undefined" && lbSnap) || {};
  const out = [];
  (s.open_trades || []).forEach((t) => out.push(t.symbol));
  if (s.cycle && s.cycle.best && s.cycle.best.symbol) out.push(s.cycle.best.symbol);
  LC_DEFAULTS.forEach((x) => out.push(x));
  return [...new Set(out)].slice(0, 6);
}
function lcOpenSet() {
  const s = (typeof lbSnap !== "undefined" && lbSnap) || {};
  return new Set((s.open_trades || []).map((t) => t.symbol));
}

function lcRenderTabs() {
  const syms = lcSymbols(), open = lcOpenSet();
  if (!LC.symbol || (!LC.picked && !syms.includes(LC.symbol))) LC.symbol = syms[0];
  if (!LC.picked && open.size && !open.has(LC.symbol)) LC.symbol = [...open][0];
  const sig = syms.join(",") + "|" + [...open].join(",") + "|" + LC.symbol;
  if (sig === LC.sig) return;
  LC.sig = sig;
  const tabs = lcEl("lbc-tabs");
  tabs.innerHTML = syms.map((s) =>
    `<button type="button" data-sym="${lbEsc(s)}" class="${s === LC.symbol ? "on" : ""}">${open.has(s) ? "<i></i>" : ""}${lbEsc(s)}</button>`
  ).join("");
}

async function lcFetch(force) {
  if (LC.busy || !LC.symbol) return;
  if (!force && Date.now() - LC.lastFetch < 9500) return;
  LC.busy = true;
  const sym = LC.symbol, tf = LC.tf;
  try {
    const count = window.innerWidth < 600 ? 50 : 90;
    const res = await api.chartRates(sym, tf, count);
    if (sym !== LC.symbol || tf !== LC.tf) return;       // user switched while loading
    LC.candles = (res.candles || []).filter((c) => c && c.close != null);
    LC.lastFetch = Date.now();
    const empty = lcEl("lbc-empty");
    if (!LC.candles.length) {
      empty.hidden = false;
      empty.textContent = "No live candles for this symbol right now. The MT5 bridge may be offline or the market closed.";
    } else empty.hidden = true;
  } catch (err) {
    LC.candles = [];
    const empty = lcEl("lbc-empty");
    empty.hidden = false; empty.textContent = `Chart unavailable: ${err.message}`;
  } finally { LC.busy = false; lcDraw(); }
}

function lcLines() {
  const s = (typeof lbSnap !== "undefined" && lbSnap) || {};
  const out = [];
  (s.open_trades || []).filter((t) => t.symbol === LC.symbol).forEach((t) => {
    out.push({ p: t.open_price, c: LC_BLUE, l: `${t.type} ${t.volume} @ ${lcFmt(t.open_price)}` });
    if (t.sl) out.push({ p: t.sl, c: LC_DOWN, l: `SL ${lcFmt(t.sl)}` });
    if (t.tp) out.push({ p: t.tp, c: LC_UP, l: `TP ${lcFmt(t.tp)}` });
  });
  return out;
}

function lcResize() {
  const cv = lcEl("lbc-canvas"); if (!cv) return false;
  const r = cv.getBoundingClientRect();
  if (!r.width) return false;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (r.width !== LC.W || r.height !== LC.H || dpr !== LC.dpr) {
    LC.W = r.width; LC.H = r.height; LC.dpr = dpr;
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  }
  return true;
}

function lcDraw() {
  if (!lcResize()) return;
  const cv = lcEl("lbc-canvas"), ctx = cv.getContext("2d");
  const { W, H, dpr } = LC;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const cs = LC.candles;
  if (!cs.length) return;

  const padR = 66, padB = 24, padT = 14, padL = 6;
  const cw = W - padL - padR, ch = H - padT - padB;
  let lo = Math.min(...cs.map((c) => c.low)), hi = Math.max(...cs.map((c) => c.high));
  const span0 = hi - lo || hi * 0.001;
  // pull trade lines into view only when they are reasonably close to the price
  const lines = lcLines().filter((l) => l.p > lo - span0 * 1.5 && l.p < hi + span0 * 1.5);
  lines.forEach((l) => { lo = Math.min(lo, l.p); hi = Math.max(hi, l.p); });
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const Y = (p) => padT + (hi - p) / (hi - lo) * ch;

  ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textBaseline = "middle";

  // grid + price axis
  ctx.strokeStyle = "rgba(255,255,255,.06)"; ctx.fillStyle = "rgba(160,170,190,.85)"; ctx.lineWidth = 1;
  const rows = 5;
  for (let i = 0; i <= rows; i++) {
    const p = hi - (hi - lo) * i / rows, y = Math.round(padT + ch * i / rows) + .5;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + cw, y); ctx.stroke();
    ctx.textAlign = "left"; ctx.fillText(lcFmt(p, cs[cs.length - 1].close), padL + cw + 8, y);
  }

  // candles
  const n = cs.length, step = cw / n, bw = Math.max(1.5, Math.min(14, step * 0.68));
  const X = (i) => padL + step * (i + 0.5);
  cs.forEach((c, i) => {
    const up = c.close >= c.open, col = up ? LC_UP : LC_DOWN, x = X(i);
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, Y(c.high)); ctx.lineTo(Math.round(x) + .5, Y(c.low)); ctx.stroke();
    const top = Y(Math.max(c.open, c.close)), h = Math.max(1, Math.abs(Y(c.open) - Y(c.close)));
    if (i === n - 1) { ctx.shadowColor = col; ctx.shadowBlur = 12; }
    ctx.fillRect(x - bw / 2, top, bw, h);
    ctx.shadowBlur = 0;
  });

  // time labels
  ctx.fillStyle = "rgba(160,170,190,.75)"; ctx.textAlign = "center";
  const every = Math.max(1, Math.round(n / (W < 500 ? 4 : 8)));
  for (let i = every; i < n; i += every) {
    const d = new Date(cs[i].time * 1000);
    ctx.fillText(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`, X(i), H - 10);
  }

  // trade lines
  lines.forEach((l) => {
    const y = Math.round(Y(l.p)) + .5;
    ctx.strokeStyle = l.c; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.2; ctx.globalAlpha = .9;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + cw, y); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    const tw = ctx.measureText(l.l).width + 12;
    ctx.fillStyle = "rgba(10,12,16,.85)"; ctx.fillRect(padL + 6, y - 9, tw, 18);
    ctx.strokeStyle = l.c; ctx.lineWidth = 1; ctx.strokeRect(padL + 6.5, y - 8.5, tw - 1, 17);
    ctx.fillStyle = l.c; ctx.textAlign = "left"; ctx.fillText(l.l, padL + 12, y + .5);
  });

  // last-price tag
  const last = cs[n - 1], first = cs[0], up = last.close >= last.open, yl = Y(last.close);
  ctx.strokeStyle = up ? LC_UP : LC_DOWN; ctx.globalAlpha = .55; ctx.setLineDash([2, 3]);
  ctx.beginPath(); ctx.moveTo(padL, Math.round(yl) + .5); ctx.lineTo(padL + cw, Math.round(yl) + .5); ctx.stroke();
  ctx.setLineDash([]); ctx.globalAlpha = 1;
  ctx.fillStyle = up ? LC_UP : LC_DOWN; ctx.fillRect(padL + cw + 2, yl - 9, padR - 4, 18);
  ctx.fillStyle = "#0A0C10"; ctx.textAlign = "left"; ctx.font = "bold 11px ui-monospace, monospace";
  ctx.fillText(lcFmt(last.close), padL + cw + 7, yl + .5);

  // crosshair
  if (LC.hover != null) {
    const i = Math.max(0, Math.min(n - 1, Math.floor((LC.hover - padL) / step)));
    ctx.strokeStyle = "rgba(255,255,255,.25)"; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(Math.round(X(i)) + .5, padT); ctx.lineTo(Math.round(X(i)) + .5, padT + ch); ctx.stroke();
    ctx.setLineDash([]);
    const c = cs[i], tip = lcEl("lbc-tip"), d = new Date(c.time * 1000);
    tip.hidden = false;
    tip.textContent = `${d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}  O ${lcFmt(c.open, last.close)}  H ${lcFmt(c.high, last.close)}  L ${lcFmt(c.low, last.close)}  C ${lcFmt(c.close, last.close)}`;
  } else lcEl("lbc-tip").hidden = true;

  // header price + change over the window
  lcEl("lbc-last").textContent = lcFmt(last.close);
  const chg = first.open ? (last.close - first.open) / first.open * 100 : 0, el = lcEl("lbc-chg");
  el.textContent = `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`; el.className = `lbc-chg ${chg >= 0 ? "up" : "down"}`;
}

document.addEventListener("DOMContentLoaded", () => {
  const card = lcEl("lbc-card"); if (!card) return;

  lcEl("lbc-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-sym]"); if (!b) return;
    LC.symbol = b.dataset.sym; LC.picked = true; LC.sig = ""; LC.candles = [];
    lcEl("lbc-empty").hidden = false; lcEl("lbc-empty").textContent = "Loading chart…";
    lcRenderTabs(); lcDraw(); lcFetch(true);
  });
  lcEl("lbc-tf").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-tf]"); if (!b) return;
    LC.tf = b.dataset.tf; LC.candles = [];
    lcEl("lbc-tf").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    lcEl("lbc-empty").hidden = false; lcEl("lbc-empty").textContent = "Loading chart…";
    lcDraw(); lcFetch(true);
  });

  const cv = lcEl("lbc-canvas");
  const move = (e) => { const r = cv.getBoundingClientRect(); LC.hover = e.clientX - r.left; lcDraw(); };
  cv.addEventListener("pointermove", move);
  cv.addEventListener("pointerleave", () => { LC.hover = null; lcDraw(); });
  cv.addEventListener("pointerdown", move);

  if (window.ResizeObserver) new ResizeObserver(() => lcDraw()).observe(lcEl("lbc-wrap"));
  window.addEventListener("resize", lcDraw);

  // overlays follow the 3s snapshot; candles refresh every 10s (only while visible)
  setInterval(() => {
    if (typeof currentView === "undefined" || currentView !== "livebot" || document.hidden) return;
    lcRenderTabs();
    lcFetch(false);
    lcDraw();
  }, 3000);
});

// First open of the tab: draw straight away instead of waiting for the interval.
document.addEventListener("click", (e) => {
  if (e.target.closest('[data-view="livebot"], [data-goto="livebot"]')) setTimeout(() => { lcRenderTabs(); lcFetch(true); }, 350);
});
if (location.hash === "#livebot") window.addEventListener("load", () => setTimeout(() => { lcRenderTabs(); lcFetch(true); }, 700));
