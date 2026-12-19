/* livechart.js — candlestick monitor on the Live Bot window.
   Draws the selected symbol's candles on a canvas and overlays the bot's own
   entry / stop-loss / take-profit lines. Candles come from GET /tools/rates
   (refreshed every 10s); the overlays follow the 3s /bot/live snapshot. */

const LC = {
  tf: "M15", symbol: null, picked: false, candles: [], busy: false, lastFetch: 0,
  hover: null, sig: "", W: 0, H: 0, dpr: 1,
  view: 0, off: 0,            // zoom: candles shown (0 = default), pan: candles scrolled back from the latest
  ema: false, fib: false, levels: true, trend: null, trendAt: 0, trendSym: null,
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
    const count = 500;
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
  const all = LC.candles;
  if (!all.length) return;
  const vis = Math.max(LC_MIN_VIS, Math.min(all.length, LC.view || (window.innerWidth < 600 ? 50 : 90)));
  LC.off = Math.max(0, Math.min(all.length - vis, LC.off));
  const cs = all.slice(all.length - vis - LC.off, all.length - LC.off);

  const padR = 66, padB = 24, padT = 14, padL = 6;
  const cw = W - padL - padR, ch = H - padT - padB;
  let lo = Math.min(...cs.map((c) => c.low)), hi = Math.max(...cs.map((c) => c.high));
  const span0 = hi - lo || hi * 0.001;
  // pull trade lines into view only when they are reasonably close to the price
  const lines = lcLines().filter((l) => l.p > lo - span0 * 1.5 && l.p < hi + span0 * 1.5);
  lines.forEach((l) => { lo = Math.min(lo, l.p); hi = Math.max(hi, l.p); });
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const last0 = cs[cs.length - 1].close;
  const Y = (p) => padT + (hi - p) / (hi - lo) * ch;

  ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textBaseline = "middle";

  // grid + price axis
  ctx.strokeStyle = "rgba(255,255,255,.06)"; ctx.fillStyle = "rgba(160,170,190,.85)"; ctx.lineWidth = 1;
  const rows = 5;
  for (let i = 0; i <= rows; i++) {
    const p = hi - (hi - lo) * i / rows, y = Math.round(padT + ch * i / rows) + .5;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + cw, y); ctx.stroke();
    ctx.textAlign = "left"; ctx.fillText(lcFmt(p, last0), padL + cw + 8, y);
  }

  // volume (subtle, bottom strip)
  const vmax = Math.max(...cs.map((x) => x.volume || 0), 1), vh = ch * 0.10;
  const stepV = cw / cs.length;
  cs.forEach((x, i) => {
    const h = (x.volume || 0) / vmax * vh; if (!h) return;
    ctx.fillStyle = x.close >= x.open ? "rgba(74,222,128,.10)" : "rgba(248,113,113,.10)";
    ctx.fillRect(padL + stepV * i + stepV * 0.16, padT + ch - h, Math.max(1, stepV * 0.68), h);
  });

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

  // EMA lines (computed on the full history so they are correct at the left edge)
  if (LC.ema) {
    const base = all.length - vis - LC.off;
    [[8, "#FBBF24"], [21, "#60A5FA"], [50, "#C084FC"], [200, "#F5F6F8"]].forEach(([per, col]) => {
      const k = 2 / (per + 1); let e = all[0].close; const arr = [];
      all.forEach((x, i) => { e = i ? x.close * k + e * (1 - k) : x.close; arr.push(e); });
      ctx.strokeStyle = col; ctx.lineWidth = per === 200 ? 1.8 : 1.2; ctx.globalAlpha = per === 200 ? .9 : .85; ctx.beginPath();
      cs.forEach((_, i) => { const y = Y(arr[base + i]), x = X(i); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.stroke(); ctx.globalAlpha = 1;
    });
  }
  // support / resistance the bot is using
  const tr = LC.trend && LC.trendSym === LC.symbol ? LC.trend : null;
  if (LC.levels && tr) {
    [[tr.resistance, "Resistance", LC_DOWN], [tr.support, "Support", LC_UP]].forEach(([p, name, col]) => {
      if (p == null || p < lo || p > hi) return;
      const y = Math.round(Y(p)) + .5;
      ctx.strokeStyle = col; ctx.globalAlpha = .45; ctx.setLineDash([2, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + cw, y); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = .9; ctx.fillStyle = col; ctx.textAlign = "right";
      ctx.fillText(`${name} ${lcFmt(p, last0)}`, padL + cw - 6, y - 8); ctx.globalAlpha = 1;
    });
  }

  // Fibonacci retracement of the latest swing leg
  if (LC.fib && tr && tr.fib) {
    const f = tr.fib, ratios = [["0.236", "23.6"], ["0.382", "38.2"], ["0.5", "50"], ["0.618", "61.8"], ["0.786", "78.6"]];
    ratios.forEach(([k, lab]) => {
      const p = f.levels[k]; if (p == null || p < lo || p > hi) return;
      const y = Math.round(Y(p)) + .5, gold = k === "0.382" || k === "0.618";
      ctx.strokeStyle = gold ? "#FBBF24" : "rgba(251,191,36,.45)"; ctx.globalAlpha = gold ? .8 : .55; ctx.setLineDash([1, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + cw, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = .95; ctx.fillStyle = "#FBBF24"; ctx.textAlign = "left"; ctx.fillText(`Fib ${lab}%`, padL + 6, y - 7); ctx.globalAlpha = 1;
    });
  }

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
  const last = all[all.length - 1], first = cs[0], up = last.close >= last.open, yl = Math.max(padT + 9, Math.min(padT + ch - 9, Y(last.close)));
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
    if (LC.hoverY != null && LC.hoverY > padT && LC.hoverY < padT + ch) {
      const pv = hi - (LC.hoverY - padT) / ch * (hi - lo);
      ctx.strokeStyle = "rgba(255,255,255,.18)"; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(padL, Math.round(LC.hoverY) + .5); ctx.lineTo(padL + cw, Math.round(LC.hoverY) + .5); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = "#2B3140"; ctx.fillRect(padL + cw + 2, LC.hoverY - 9, padR - 4, 18);
      ctx.fillStyle = "#F5F6F8"; ctx.textAlign = "left"; ctx.font = "11px ui-monospace, monospace"; ctx.fillText(lcFmt(pv, last0), padL + cw + 7, LC.hoverY + .5);
    }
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
  const move = (e) => { const r = cv.getBoundingClientRect(); LC.hover = e.clientX - r.left; LC.hoverY = e.clientY - r.top; lcDraw(); };
  cv.addEventListener("pointermove", move);
  cv.addEventListener("pointerleave", () => { LC.hover = null; LC.hoverY = null; lcDraw(); });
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


/* ---------- zoom / pan / fullscreen / indicators ---------- */
const LC_MIN_VIS = 25;
function lcCurView() { return Math.max(LC_MIN_VIS, Math.min(LC.candles.length || 90, LC.view || (window.innerWidth < 600 ? 50 : 90))); }
// Zoom by factor f (>1 zooms out) keeping the candle under `fx` (0 = left edge, 1 = right edge) in place.
function lcSetView(target, fx) {
  const n = LC.candles.length || 200, cur = lcCurView();
  const next = Math.round(Math.max(LC_MIN_VIS, Math.min(n, target)));
  if (next === cur) return;
  const left = n - cur - LC.off, anchor = left + fx * cur;
  const newLeft = anchor - fx * next;
  LC.view = next; LC.off = Math.max(0, Math.round(n - next - newLeft));
  lcDraw();
}
function lcZoom(f, fx) { lcSetView(lcCurView() * f, fx == null ? 1 : fx); }
function lcFx(clientX) {
  const r = lcEl("lbc-canvas").getBoundingClientRect();
  return Math.max(0, Math.min(1, (clientX - r.left - 6) / Math.max(1, r.width - 72)));
}
function lcResetView() { LC.view = 0; LC.off = 0; lcDraw(); }

async function lcTrend(force) {
  if (!LC.symbol) return;
  if (!force && LC.trendSym === LC.symbol && Date.now() - LC.trendAt < 60000) return;
  LC.trendAt = Date.now();
  const sym = LC.symbol;
  try {
    const t = await api.trendRead(sym);
    if (sym !== LC.symbol) return;
    LC.trend = t; LC.trendSym = sym;
    lcRenderTrend();
    lcDraw();
  } catch (_) { /* optional overlay: the chart still works without it */ }
}

function lcRenderTrend() {
  const el = lcEl("lbc-trend"), box = lcEl("lbc-read");
  const t = LC.trendSym === LC.symbol ? LC.trend : null;
  if (!el || !box) return;
  if (!t) { el.hidden = true; return; }
  const lab = t.trend_label || "SIDEWAYS";
  el.hidden = false;
  el.dataset.t = lab;
  el.textContent = lab === "UPTREND" ? "▲ UPTREND" : lab === "DOWNTREND" ? "▼ DOWNTREND" : "◆ SIDEWAYS";
  const sup = t.support != null ? lcFmt(t.support, t.price) : "—", res = t.resistance != null ? lcFmt(t.resistance, t.price) : "—";
  const why = (t.reason || []).slice(0, 3).map((x) => `<li>${lbEsc(x)}</li>`).join("");
  box.innerHTML = `<div class="lbc-read-top"><b>${lbEsc(t.symbol)}</b>
      <span>Trend (1h): <b class="tr-${lab}">${lab}</b></span>
      <span>Regime (15m): <b>${lbEsc(t.regime || "—")}</b></span>
      <span>RSI <b>${t.rsi ?? "—"}</b></span><span>ADX <b>${t.adx ?? "—"}</b></span>
      <span>Support <b>${sup}</b></span><span>Resistance <b>${res}</b></span>
      ${t.fib ? `<span>Fib 38.2 / 50 / 61.8 <b>${lcFmt(t.fib.levels["0.382"], t.price)} / ${lcFmt(t.fib.levels["0.5"], t.price)} / ${lcFmt(t.fib.levels["0.618"], t.price)}</b></span>` : ""}</div>
    <p class="lbc-read-say">${lab === "UPTREND" ? "The bot sees an uptrend, so it only looks for BUY setups (pullbacks or breakouts)."
      : lab === "DOWNTREND" ? "The bot sees a downtrend, so it only looks for SELL setups (pullbacks or breakouts)."
      : "No clear trend — the bot stands aside instead of guessing."}
      ${t.direction && t.direction !== "HOLD" ? ` Current signal: <b>${lbEsc(t.direction)}</b> ${t.confidence}% (${lbEsc(t.setup || "")}).` : ""}</p>
    ${why ? `<ul>${why}</ul>` : ""}`;
}

document.addEventListener("DOMContentLoaded", () => {
  const card = lcEl("lbc-card"); if (!card) return;
  const cv = lcEl("lbc-canvas");

  lcEl("lbc-zin").addEventListener("click", () => lcZoom(0.7));
  lcEl("lbc-zout").addEventListener("click", () => lcZoom(1.4));
  lcEl("lbc-reset").addEventListener("click", lcResetView);
  lcEl("lbc-ema").addEventListener("click", (e) => { LC.ema = !LC.ema; e.currentTarget.classList.toggle("on", LC.ema); const k = lcEl("lbc-emakey"); if (k) k.hidden = !LC.ema; lcDraw(); });
  lcEl("lbc-fib").addEventListener("click", (e) => { LC.fib = !LC.fib; e.currentTarget.classList.toggle("on", LC.fib); if (LC.fib) lcTrend(true); lcDraw(); });
  lcEl("lbc-lv").addEventListener("click", (e) => { LC.levels = !LC.levels; e.currentTarget.classList.toggle("on", LC.levels); lcDraw(); });
  lcEl("lbc-ind").addEventListener("click", (e) => {
    const box = lcEl("lbc-read"); box.hidden = !box.hidden; e.currentTarget.classList.toggle("on", !box.hidden);
    if (!box.hidden) { box.innerHTML = "Reading the market…"; lcTrend(true); }
  });
  lcEl("lbc-full").addEventListener("click", () => {
    card.classList.toggle("full"); document.body.classList.toggle("lbc-noscroll", card.classList.contains("full"));
    setTimeout(lcDraw, 60);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && card.classList.contains("full")) lcEl("lbc-full").click(); });

  // wheel = zoom; drag = pan; two-finger pinch = zoom
  // Plain scrolling must scroll the PAGE. The chart only zooms on Ctrl/⌘ + wheel (also what a
  // trackpad pinch sends), or when it is fullscreen. Zoom is gentle and size-aware.
  cv.addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey || card.classList.contains("full"))) return;
    e.preventDefault();
    const dy = Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode === 1 ? 16 : 1)));
    lcZoom(Math.exp(dy * 0.0035), lcFx(e.clientX));
  }, { passive: false });
  const pts = new Map(); let dragX = null, dragOff = 0, pinch0 = 0, pinchView = 0;
  cv.addEventListener("pointerdown", (e) => {
    pts.set(e.pointerId, e.clientX); cv.setPointerCapture(e.pointerId);
    if (pts.size === 1) { dragX = e.clientX; dragOff = LC.off; }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.abs(a - b) || 1; pinchView = lcCurView(); }
  });
  cv.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, e.clientX);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()]; const d = Math.abs(a - b) || 1;
      lcSetView(pinchView * Math.pow(pinch0 / d, 0.8), lcFx((a + b) / 2)); return;
    }
    if (dragX != null) {
      const vis = LC.view || (window.innerWidth < 600 ? 50 : 90), stepPx = (LC.W - 72) / vis;
      const dOff = Math.round((e.clientX - dragX) / stepPx);
      const noff = dragOff + dOff;
      if (noff !== LC.off) { LC.off = noff; lcDraw(); }
    }
  });
  const up = (e) => { pts.delete(e.pointerId); if (!pts.size) dragX = null; };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);

  // keep the trend overlay fresh while the tab is open
  setInterval(() => {
    if (typeof currentView === "undefined" || currentView !== "livebot" || document.hidden) return;
    lcTrend(false);
  }, 15000);
  lcEl("lbc-tabs").addEventListener("click", () => { LC.off = 0; setTimeout(() => { lcTrend(true); lcRenderTrend(); }, 50); });
});
