/* extras.js — Review card + suggestions, Adaptive backtester, Learn glossary,
   and a gentle "server is waking up" notice (Render's free tier sleeps). */

const xEsc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const xEl = (id) => document.getElementById(id);
const xMoney = (n) => (n == null ? "—" : `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`);

/* ------------------------------ wake-up notice ------------------------------ */
(function wakeNotice() {
  let shown = false;
  const base = (typeof BACKEND_URL !== "undefined" ? BACKEND_URL : "") + "/";
  const t = setTimeout(() => {
    if (shown) return; shown = true;
    const b = document.createElement("div");
    b.id = "wake-note"; b.className = "wake-note";
    b.textContent = "Waking the server up (free hosting sleeps when idle). This can take up to a minute the first time…";
    document.body.appendChild(b);
  }, 2500);
  fetch(base, { cache: "no-store" }).catch(() => {}).finally(() => { clearTimeout(t); xEl("wake-note")?.remove(); shown = true; });
})();

/* ---------------------------------- review ---------------------------------- */
let RV = { period: "week" };
async function loadReview() {
  const body = xEl("rv-body"); if (!body) return;
  body.innerHTML = "Loading…";
  try {
    const r = await api.reportsReview(RV.period);
    const s = r.stats || {};
    body.innerHTML = `
      <p class="rv-text">${xEsc(r.text)} ${r.ai_written ? `<span class="an-src">✦ AI-written (${xEsc(r.ai_source || "AI")})</span>` : ""}</p>
      ${s.trades ? `<div class="rv-chips"><span>${s.trades} trades</span><span>${Number(s.win_rate).toFixed(0)}% won</span><span class="${s.net >= 0 ? "up" : "down"}">${xMoney(s.net)}</span><span>drawdown ${xMoney(s.max_drawdown)}</span></div>` : ""}
      <h4 class="an-h">Suggestions <span class="muted" style="text-transform:none;letter-spacing:0">— nothing changes unless you press Apply</span></h4>
      <ul class="rv-sug">${(r.suggestions || []).map((x, i) => `
        <li><div><b>${xEsc(x.title)}</b><p class="muted">${xEsc(x.why)}</p></div>
        ${x.apply ? `<button class="btn btn-ghost" data-rv-apply="${i}" type="button">Apply</button>` : ""}</li>`).join("")}</ul>`;
    body.querySelectorAll("[data-rv-apply]").forEach((b) => b.addEventListener("click", async () => {
      const sug = r.suggestions[Number(b.dataset.rvApply)];
      b.disabled = true;
      try { await api.saveBotConfig(sug.apply); b.textContent = "Applied ✓"; showToast("Bot setting updated", "success"); }
      catch (e) { b.disabled = false; showToast(e.message, "error"); }
    }));
  } catch (e) { body.innerHTML = `<span class="down">Could not load the review: ${xEsc(e.message)}</span>`; }
}
document.addEventListener("DOMContentLoaded", () => {
  const tabs = xEl("rv-tabs"); if (!tabs) return;
  tabs.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-p]"); if (!b) return;
    RV.period = b.dataset.p; tabs.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); loadReview();
  });
});

/* --------------------------- adaptive backtester ---------------------------- */
function xCurve(cv, pts) {
  if (!cv || !pts || pts.length < 2) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2), W = Math.max(260, cv.parentElement.getBoundingClientRect().width - 32), H = 170;
  cv.style.width = W + "px"; cv.style.height = H + "px"; cv.width = W * dpr; cv.height = H * dpr;
  const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ys = [0, ...pts.map((p) => p.equity)], lo = Math.min(...ys), hi = Math.max(...ys), sp = hi - lo || 1;
  const X = (i) => 8 + (W - 64) * i / (pts.length - 1), Y = (v) => 8 + (H - 20) * (1 - (v - lo) / sp);
  ctx.font = "11px ui-monospace, monospace"; ctx.fillStyle = "rgba(160,170,190,.85)"; ctx.textBaseline = "middle";
  ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(8, Y(0)); ctx.lineTo(W - 56, Y(0)); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillText("0", W - 50, Y(0)); ctx.fillText(hi.toFixed(0), W - 50, Y(hi)); if (lo < 0) ctx.fillText(lo.toFixed(0), W - 50, Y(lo));
  const end = pts[pts.length - 1].equity;
  ctx.strokeStyle = end >= 0 ? "#4ADE80" : "#F87171"; ctx.lineWidth = 2; ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(X(i), Y(p.equity)) : ctx.moveTo(X(i), Y(p.equity)))); ctx.stroke();
}

function abtRender(results, failed, opts) {
  const ok = results.filter((r) => r && !r.error);
  const box = xEl("abt-result");
  if (!ok.length) { box.innerHTML = `<section class="card"><div class="empty-state">${xEsc(failed[0] || "No results")}</div></section>`; return; }
  const n = ok.reduce((a, r) => a + r.trades, 0), totR = ok.reduce((a, r) => a + r.total_r, 0), wins = ok.reduce((a, r) => a + r.wins, 0);
  const avgR = n ? totR / n : null, wr = n ? wins / n * 100 : 0;
  const worstDD = Math.max(...ok.map((r) => r.max_drawdown_money));
  const pf = ok.length === 1 ? ok[0].profit_factor : null;
  const v = ok.length === 1 ? ok[0].verdict : abtVerdict(n, avgR);
  const lvl = { promising: "ok", marginal: "warn", weak: "bad", thin: "warn", none: "warn" }[v.level] || "warn";
  const days = ok[0].days;
  box.innerHTML = `
    <section class="card abt-verdict" data-l="${lvl}"><b>${xEsc(v.level.toUpperCase())}</b><p>${xEsc(v.text)}</p></section>
    <section class="stat-grid" style="margin:16px 0">
      <div class="card stat-card"><span class="stat-label">Trades</span><span class="stat-value">${n}</span><span class="muted lb-sub">${days} days</span></div>
      <div class="card stat-card"><span class="stat-label">Win rate</span><span class="stat-value">${wr.toFixed(0)}%</span></div>
      <div class="card stat-card"><span class="stat-label">Avg R / trade</span><span class="stat-value ${avgR >= 0 ? "up" : "down"}">${avgR == null ? "—" : (avgR >= 0 ? "+" : "") + avgR.toFixed(2)}</span></div>
      <div class="card stat-card"><span class="stat-label">Total R</span><span class="stat-value ${totR >= 0 ? "up" : "down"}">${(totR >= 0 ? "+" : "") + totR.toFixed(1)}</span></div>
      <div class="card stat-card"><span class="stat-label">Worst drawdown</span><span class="stat-value down">${xMoney(worstDD)}</span></div>
      ${pf != null ? `<div class="card stat-card"><span class="stat-label">Profit factor</span><span class="stat-value">${pf}</span></div>` : ""}
    </section>
    ${ok.length === 1 ? `<section class="card rp-curve"><canvas id="abt-curve"></canvas></section>` : ""}
    <div class="section-title"><h2>By symbol</h2></div>
    <section class="card"><div class="table-scroll"><table><thead><tr><th>Symbol</th><th>Trades</th><th>Win %</th><th>Avg R</th><th>Net %</th><th>Max dip</th></tr></thead><tbody>
      ${ok.map((r) => `<tr><td><strong>${xEsc(r.symbol)}</strong></td><td>${r.trades}</td><td>${r.win_rate}%</td><td class="${(r.avg_r || 0) >= 0 ? "up" : "down"}">${r.avg_r ?? "—"}</td><td class="${r.net_pct >= 0 ? "up" : "down"}">${r.net_pct}%</td><td>${xMoney(r.max_drawdown_money)}</td></tr>`).join("")}
    </tbody></table></div></section>
    ${ok.length === 1 && ok[0].exit_reasons.length ? `<div class="section-title"><h2>How trades ended</h2></div><section class="card">${rpBar(ok[0].exit_reasons, (x) => `${xEsc(x.key)} <small class="muted">${x.trades}</small>`)}</section>` : ""}
    ${failed.length ? `<p class="muted" style="margin-top:12px">Skipped: ${failed.map(xEsc).join("; ")}</p>` : ""}
    <p class="muted abt-note">Assumptions: orders fill at the next candle's open plus a typical spread; if one candle touches both stop and target the stop counts first; there is no historical news filter and no minimum-lot effect (risk is exactly ${opts.risk}% per trade); each symbol is simulated on its own. Real trading will differ, usually for the worse.</p>`;
  if (ok.length === 1) xCurve(xEl("abt-curve"), ok[0].equity_curve);
}
function abtVerdict(n, avgR) {
  if (!n) return { level: "none", text: "No trades in this period with your current settings." };
  if (n < 30) return { level: "thin", text: `Only ${n} trades across all symbols — too few to judge. Try a longer period.` };
  if (avgR > 0.1) return { level: "promising", text: `Positive overall: ${avgR >= 0 ? "+" : ""}${avgR.toFixed(2)}R per trade over ${n} trades. Promising — now confirm on demo before risking real money.` };
  if (avgR > 0) return { level: "marginal", text: `Barely positive (${avgR.toFixed(2)}R per trade). Costs could erase this.` };
  return { level: "weak", text: `Negative overall (${avgR.toFixed(2)}R per trade over ${n} trades). Do not trade this live; tune the settings on demo first.` };
}
document.addEventListener("DOMContentLoaded", () => {
  const f = xEl("abt-form"); if (!f) return;
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = xEl("abt-run"), sel = xEl("abt-symbol").value;
    const syms = sel === "ALL" ? ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "NAS100", "BTCUSD"] : [sel];
    const opts = { days: Number(xEl("abt-days").value), balance: Number(xEl("abt-bal").value) || 1000, risk: Number(xEl("abt-risk").value) || 1 };
    btn.disabled = true; const out = [], failed = [];
    for (let i = 0; i < syms.length; i++) {
      xEl("abt-result").innerHTML = `<section class="card"><div class="empty-state">Testing ${xEsc(syms[i])} (${i + 1} of ${syms.length})… loading history from MT5 can take a little while.</div></section>`;
      try { out.push(await api.backtestAdaptive({ symbol: syms[i], days: opts.days, balance: opts.balance, risk_pct: opts.risk, use_my_settings: xEl("abt-set").value === "1" })); }
      catch (err) { failed.push(`${syms[i]}: ${err.message}`); }
    }
    abtRender(out, failed, opts); btn.disabled = false;
  });
});

/* ---------------------------------- learn ----------------------------------- */
const LEARN = [
  ["Pip", "The standard small unit of price movement. For most pairs it is the 4th decimal (EURUSD 1.1000 → 1.1001 is one pip); for yen pairs it is the 2nd decimal."],
  ["Lot", "The size of a trade. 1.00 lot = 100,000 units of currency; 0.01 lot (the smallest on most accounts) = 1,000 units. A bigger lot means bigger wins and bigger losses per pip."],
  ["Leverage", "Borrowed buying power from your broker (e.g. 1:500). It reduces the margin needed to open a trade but does NOT change how much you win or lose per pip."],
  ["Margin", "The money your broker locks while a trade is open. Free margin is what you still have available."],
  ["Spread", "The small gap between the buy and sell price. It is the broker's fee, and you start every trade slightly behind by that amount."],
  ["Stop-loss (SL)", "An order that closes a trade at a set loss, so one mistake cannot grow without limit. The bot places one on every trade."],
  ["Take-profit (TP)", "An order that closes a trade automatically once it reaches a target profit."],
  ["Risk : Reward / R", "R is the amount you risk on a trade. If you risk $5 and aim to make $10, the reward:risk is 1:2 (2R). Winning +2R or losing −1R lets you be right less than half the time and still profit."],
  ["Win rate", "The share of trades that finish in profit. It means little alone — a 70% win rate can still lose money if the losses are bigger than the wins."],
  ["Expectancy", "What an average trade returns, win or lose. Positive expectancy over many trades is what a working strategy needs."],
  ["Profit factor", "Total profits divided by total losses. Above 1 means profit; around 1.5 or more is considered healthy."],
  ["Drawdown", "A fall from a peak in your profit/balance. Max drawdown is the worst such fall — a measure of how much pain the strategy can cause."],
  ["Uptrend / Downtrend / Sideways", "Uptrend: price makes higher highs and higher lows. Downtrend: lower highs and lower lows. Sideways: no clear direction. The bot only trades with a clear trend (unless you enable range trading)."],
  ["Support", "A price floor where buyers have tended to step in and stop a fall."],
  ["Resistance", "A price ceiling where sellers have tended to step in and stop a rise."],
  ["EMA (moving average)", "A smoothed average of recent prices that reacts faster to new moves than a simple average. EMA 8/21/50 are short/medium trend guides."],
  ["200 EMA", "A long-term average many traders use as the dividing line: price above it leans bullish, below it leans bearish. The bot prefers trades that agree with the H1 200 EMA."],
  ["RSI", "Relative Strength Index, from 0 to 100. Above ~70 = stretched upward (overbought), below ~30 = stretched downward (oversold). It warns about chasing moves."],
  ["ADX", "Measures how strong a trend is, not its direction. Below ~17 is choppy, above ~22 is trending, above ~30 is strong."],
  ["ATR", "Average True Range: how far price typically moves per candle. The bot sizes stops and trailing stops in ATR so they fit the market's current volatility."],
  ["Fibonacci retracement", "Levels (38.2%, 50%, 61.8%) marking how deep a pullback went into the last move. The 38–62% zone is where trend pullbacks often turn. A guide, not a guarantee."],
  ["Pullback", "A short move against the trend. The bot looks to join the trend after a pullback finishes."],
  ["Breakout", "Price pushing through its recent range with strong momentum."],
  ["Timeframes (M5, M15, H1, H4)", "Candle sizes: M5 = 5 minutes, M15 = 15 minutes, H1 = 1 hour, H4 = 4 hours. The bot reads the 4h and 1h for direction, the 15m for the setup and the 5m for entry timing."],
  ["Market regime", "The market's current mood: trending, ranging (bouncing in a box), transition, or volatile (a spike). Trend strategies work in trends and get chopped up in ranges."],
  ["Break-even", "Moving the stop to your entry price (plus a sliver) once a trade is in profit, so it can no longer lose."],
  ["Trailing stop", "A stop that follows price in your favour, locking in profit as the trade moves, but never moves backward."],
  ["Confidence", "The bot's 0–100% score for a setup, built from trend, momentum, levels and the higher timeframes. It trades only above your minimum."],
  ["Slippage", "When your order fills at a slightly worse price than expected, common in fast markets."],
  ["Backtest", "Replaying a strategy on past data to see how it would have done. Useful but never a promise — markets change, and real fills are worse."],
  ["Demo vs real account", "A demo account uses pretend money with real prices. Prove the bot on demo before using real money."],
  ["Equity curve", "A line of your cumulative profit over time. You want it to climb without deep, long dips."],
];
function renderLearn() {
  const q = (xEl("learn-q")?.value || "").trim().toLowerCase();
  const list = xEl("learn-list"); if (!list) return;
  const rows = LEARN.filter(([t, d]) => !q || t.toLowerCase().includes(q) || d.toLowerCase().includes(q));
  list.innerHTML = rows.length ? rows.map(([t, d]) => `<section class="card learn-item"><h3>${xEsc(t)}</h3><p>${xEsc(d)}</p></section>`).join("")
    : `<section class="card"><div class="empty-state">No matching term.</div></section>`;
}
document.addEventListener("DOMContentLoaded", () => xEl("learn-q")?.addEventListener("input", renderLearn));
