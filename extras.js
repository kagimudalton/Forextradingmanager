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

/* Compare: same history, several rule variations, per-variant totals across symbols */
document.addEventListener("DOMContentLoaded", () => {
  const btn = xEl("abt-cmp"); if (!btn) return;
  btn.addEventListener("click", async () => {
    const sel = xEl("abt-symbol").value;
    const syms = sel === "ALL" ? ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "NAS100", "BTCUSD"] : [sel];
    const days = Number(xEl("abt-days").value), balance = Number(xEl("abt-bal").value) || 1000, risk = Number(xEl("abt-risk").value) || 1;
    const tot = {}, order = [], failed = []; let cf = { ema200: 0, h4: 0 };
    btn.disabled = true; xEl("abt-run").disabled = true;
    for (let i = 0; i < syms.length; i++) {
      xEl("abt-result").innerHTML = `<section class="card"><div class="empty-state">Comparing rules on ${xEsc(syms[i])} (${i + 1} of ${syms.length})… this takes a little while.</div></section>`;
      try {
        const r = await api.backtestCompare({ symbol: syms[i], days, balance, risk_pct: risk });
        r.variants.forEach((v) => {
          if (!tot[v.name]) { tot[v.name] = { trades: 0, wins: 0, total_r: 0, dd: 0 }; order.push(v.name); }
          const t = tot[v.name]; t.trades += v.trades; t.wins += v.wins; t.total_r += v.total_r; t.dd = Math.max(t.dd, v.max_drawdown_money);
          if (v.name === "Both filters off" && v.conflicts) { cf.ema200 += v.conflicts.ema200 || 0; cf.h4 += v.conflicts.h4 || 0; }
        });
      } catch (e) { failed.push(`${syms[i]}: ${e.message}`); }
    }
    btn.disabled = false; xEl("abt-run").disabled = false;
    if (!order.length) { xEl("abt-result").innerHTML = `<section class="card"><div class="empty-state">${xEsc(failed[0] || "No results")}</div></section>`; return; }
    const rs = order.map((n) => tot[n].total_r), top = Math.max(...rs);
    const same = rs.every((x) => Math.abs(x - rs[0]) < 0.05 && tot[order[rs.indexOf(x)]].trades === tot[order[0]].trades);
    const best = same ? null : top;                       // no "best" label when nothing differs
    const tie = rs.filter((x) => Math.abs(x - top) < 0.05).length > 1;
    xEl("abt-result").innerHTML = `
      <div class="section-title"><h2>Rule comparison — ${days} days, ${syms.length} symbol${syms.length > 1 ? "s" : ""}</h2></div>
      <section class="card"><div class="table-scroll"><table><thead><tr><th>Rules</th><th>Trades</th><th>Win %</th><th>Avg R</th><th>Total R</th><th>Max dip</th></tr></thead><tbody>
      ${order.map((n) => { const t = tot[n], avg = t.trades ? t.total_r / t.trades : 0;
        return `<tr><td><strong>${xEsc(n)}</strong>${best !== null && !tie && t.total_r === best ? ' <small class="up">best</small>' : ""}</td><td>${t.trades}</td><td>${t.trades ? (t.wins / t.trades * 100).toFixed(0) : 0}%</td><td class="${avg >= 0 ? "up" : "down"}">${avg.toFixed(2)}</td><td class="${t.total_r >= 0 ? "up" : "down"}">${t.total_r.toFixed(1)}</td><td>${xMoney(t.dd)}</td></tr>`; }).join("")}
      </tbody></table></div></section>
      <p class="muted abt-note">${same ? "These rule sets gave identical results. " : ""}In this period, <b>${cf.ema200}</b> setup${cf.ema200 === 1 ? "" : "s"} that reached the confidence bar went against the H1 200 EMA and <b>${cf.h4}</b> against the H4 trend. ${cf.ema200 + cf.h4 === 0 ? "So those two filters had nothing to block here — the score already marks such setups down by 10–12 points, so few reach the bar. That is why switching them off changes nothing." : "Those are the only trades the filters could change."}</p>
      ${failed.length ? `<p class="muted" style="margin-top:12px">Skipped: ${failed.map(xEsc).join("; ")}</p>` : ""}
      <p class="muted abt-note">How to read it: pick the rules with a good Total R <em>and</em> a sensible number of trades. A variant that only wins by taking far more trades, or only on one symbol, is not a clear improvement. Same assumptions as the main test (no news filter, spread included). Past results never promise future ones.</p>`;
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


/* ------------------------- skipped-setups scoreboard ------------------------- */
async function loadShadow() {
  const box = xEl("sh-card"); if (!box) return;
  try {
    const r = await api.botShadow(14);
    if (!r.total) {
      box.innerHTML = `<div class="empty-state">Nothing tracked yet. Each time the bot skips a setup it notes the trade it would have taken, then checks later how it ended. Leave the bot running.</div>`;
      return;
    }
    box.innerHTML = `
      <p class="muted" style="margin:0 0 10px;line-height:1.55">Last 14 days: <b>${r.total}</b> skipped setups, <b>${r.resolved}</b> already played out. Positive R means the skip <em>cost</em> you; negative R means it <em>saved</em> you. Ignores spread, so slightly optimistic.</p>
      <div class="table-scroll"><table><thead><tr><th>Why it was skipped</th><th>Skipped</th><th>Done</th><th>Win %</th><th>Net R</th></tr></thead><tbody>
      ${r.groups.map((g) => `<tr><td><strong>${xEsc(g.label)}</strong>${g.resolved ? ` <span class="${g.total_r >= 0 ? "up" : "down"}">${g.total_r >= 0 ? "+" : ""}${g.total_r.toFixed(1)}R</span>` : ""}<br><small class="muted">${xEsc(g.verdict)}</small></td><td>${g.skipped}</td><td>${g.resolved}</td><td>${g.win_rate == null ? "—" : g.win_rate + "%"}</td><td class="${g.total_r >= 0 ? "up" : "down"}">${g.resolved ? (g.total_r >= 0 ? "+" : "") + g.total_r.toFixed(1) : "—"}</td></tr>`).join("")}
      </tbody></table></div>`;
  } catch (e) { box.innerHTML = `<div class="empty-state">Could not load: ${xEsc(e.message)}</div>`; }
}
document.addEventListener("DOMContentLoaded", () => {
  setTimeout(loadShadow, 3000);
  setInterval(() => { if (typeof currentView !== "undefined" && currentView === "livebot" && !document.hidden) loadShadow(); }, 60000);
  document.querySelectorAll('[data-view="livebot"]').forEach((b) => b.addEventListener("click", () => setTimeout(loadShadow, 400)));
});

/* ------------------------------ Live Bot tabs ------------------------------- */
function lbShowPane(name) {
  document.querySelectorAll("#view-livebot .lb-pane").forEach((p) => { p.hidden = p.dataset.pane !== name; });
  document.querySelectorAll("#lb-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.pane === name));
  try { localStorage.setItem("lb_pane", name); } catch (e) { /* storage may be blocked */ }
  if (name === "chart") setTimeout(() => { window.dispatchEvent(new Event("resize")); if (typeof lcDraw === "function") lcDraw(); }, 60);
  if (name === "activity" && typeof loadShadow === "function") loadShadow();
  if (name === "settings") loadAlerts();
}
document.addEventListener("DOMContentLoaded", () => {
  const tabs = xEl("lb-tabs"); if (!tabs) return;
  tabs.addEventListener("click", (e) => { const b = e.target.closest("button[data-pane]"); if (b) lbShowPane(b.dataset.pane); });
  let saved = "overview"; try { saved = localStorage.getItem("lb_pane") || "overview"; } catch (e) { /* ignore */ }
  if (!document.querySelector(`#lb-tabs [data-pane="${saved}"]`)) saved = "overview";
  lbShowPane(saved);
});

/* --------------------------------- alerts ----------------------------------- */
async function loadAlerts() {
  const box = xEl("al-card"); if (!box) return;
  let a;
  try { a = await api.alertsGet(); } catch (e) { box.innerHTML = `<div class="empty-state">Could not load: ${xEsc(e.message)}</div>`; return; }
  const tog = (k, label) => `<label class="al-row"><span>${label}</span><input type="checkbox" data-al="${k}" ${a[k] ? "checked" : ""}></label>`;
  box.innerHTML = `
    <p class="muted" style="margin:0 0 12px;line-height:1.55">Get a message when the bot opens or closes a trade, hits a safety limit, or loses the MT5 bridge. Alerts only arrive while the bot is running.</p>
    <div class="al-chan">
      <div><strong>Telegram</strong><br><small class="muted">${!a.telegram_available ? "Not set up on the server yet (needs TELEGRAM_BOT_TOKEN on Render)." : a.telegram_linked ? "Connected ✓" : "Free and instant. Tap Connect, then press Start in Telegram."}</small></div>
      <div>${!a.telegram_available ? "" : a.telegram_linked
        ? `<button class="btn btn-ghost" id="al-unlink" type="button">Disconnect</button>`
        : `<button class="btn btn-primary" id="al-link" type="button">Connect</button>`}</div>
    </div>
    <div id="al-linkbox" hidden></div>
    <div class="al-chan">
      <div><strong>Email</strong><br><small class="muted">${a.email_available ? "Sent to your account email." : "Email isn't set up on the server."}</small></div>
      <div><input type="checkbox" data-al="email_on" ${a.email_on ? "checked" : ""} ${a.email_available ? "" : "disabled"} aria-label="Email alerts"></div>
    </div>
    <h4 class="an-h" style="margin-top:14px">Tell me when…</h4>
    ${tog("on_open", "the bot opens a trade")}${tog("on_close", "a bot trade closes")}${tog("on_offline", "the MT5 bridge goes offline or comes back")}${tog("on_limit", "a safety limit stops trading")}
    <div style="margin-top:12px"><button class="btn btn-ghost" id="al-test" type="button">Send a test alert</button></div>`;
  box.querySelectorAll("[data-al]").forEach((c) => c.addEventListener("change", async () => {
    try { await api.alertsSave({ [c.dataset.al]: c.checked }); showToast("Saved", "success"); }
    catch (e) { c.checked = !c.checked; showToast(e.message, "error"); }
  }));
  xEl("al-test")?.addEventListener("click", async () => {
    try { await api.alertsTest(); showToast("Test alert sent", "success"); } catch (e) { showToast(e.message, "error"); }
  });
  xEl("al-unlink")?.addEventListener("click", async () => { try { await api.alertsUnlink(); } catch (e) { showToast(e.message, "error"); } loadAlerts(); });
  xEl("al-link")?.addEventListener("click", async () => {
    const lb = xEl("al-linkbox");
    try {
      const r = await api.alertsLink();
      lb.hidden = false;
      lb.innerHTML = `<div class="al-steps">
        ${r.link ? `<p>1. <a class="btn btn-primary" href="${xEsc(r.link)}" target="_blank" rel="noopener">Open Telegram</a> and press <b>Start</b>.</p>` : `<p>1. Open <b>@${xEsc(r.bot || "your bot")}</b> in Telegram and send: <code>/start ${xEsc(r.code)}</code></p>`}
        <p>2. Come back here and press <button class="btn btn-ghost" id="al-check" type="button">I pressed Start</button></p></div>`;
      xEl("al-check").addEventListener("click", async () => {
        try { const c = await api.alertsCheck(); if (c.linked) { showToast("Telegram connected", "success"); loadAlerts(); } else showToast(c.hint || "Not seen yet — press Start in Telegram first, then try again.", "error"); }
        catch (e) { showToast(e.message, "error"); }
      });
    } catch (e) { showToast(e.message, "error"); }
  });
}

/* ------------------------- phone bottom navigation -------------------------- */
document.addEventListener("DOMContentLoaded", () => {
  const side = document.querySelector(".sidebar"); if (!side) return;
  const links = [...side.querySelectorAll("a.nav-link")];
  const main = [["overview", "◧", "Home"], ["livebot", "◉", "Bot"], ["portfolio", "▤", "Trades"], ["reports", "▦", "Reports"]];
  const nav = document.createElement("nav"); nav.id = "bnav"; nav.setAttribute("aria-label", "Main");
  nav.innerHTML = main.map(([v, ic, t]) => `<button type="button" data-bv="${v}"><span>${ic}</span>${t}</button>`).join("") + `<button type="button" id="bnav-more"><span>☰</span>More</button>`;
  const sheet = document.createElement("div"); sheet.id = "bsheet"; sheet.hidden = true;
  const rest = links.filter((a) => !main.some(([v]) => v === a.dataset.view));
  sheet.innerHTML = `<div class="bsheet-card"><div class="bsheet-grid">${rest.map((a, i) => `<button type="button" data-bi="${i}">${a.innerHTML}</button>`).join("")}</div></div>`;
  document.body.append(nav, sheet);
  const sync = () => {
    const cur = typeof currentView !== "undefined" ? currentView : "";
    nav.querySelectorAll("[data-bv]").forEach((b) => b.classList.toggle("on", b.dataset.bv === cur));
    xEl("bnav-more").classList.toggle("on", !main.some(([v]) => v === cur));
  };
  nav.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "bnav-more") { sheet.hidden = !sheet.hidden; return; }
    sheet.hidden = true; links.find((a) => a.dataset.view === b.dataset.bv)?.click(); setTimeout(sync, 60);
  });
  sheet.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-bi]");
    if (b) { rest[Number(b.dataset.bi)].click(); setTimeout(sync, 60); }
    sheet.hidden = true;
  });
  window.addEventListener("hashchange", () => setTimeout(sync, 60));
  setInterval(sync, 1500); sync();
});


/* ------------------------- bot vs manual (journal) -------------------------- */
async function loadSources() {
  const box = xEl("src-card"); if (!box) return;
  try {
    const r = await api.journalSources(30);
    const col = (title, g) => `<div class="src-col"><h4>${title}</h4>${g.trades ? `
      <div class="src-big ${g.net >= 0 ? "up" : "down"}">${xMoney(g.net)}</div>
      <small class="muted">${g.trades} trades · ${g.win_rate}% won · avg ${xMoney(g.avg)}</small>` : `<small class="muted">No closed trades in the last ${r.days} days.</small>`}</div>`;
    const rows = (r.manual_recent || []).map((m) => `<tr><td><strong>${xEsc(m.symbol)}</strong> <span class="opp-dir ${xEsc(m.type)}">${xEsc(m.type)}</span></td><td class="${m.profit >= 0 ? "up" : "down"}">${xMoney(m.profit)}</td><td>${m.bot_skipped ? `<small>Bot skipped a similar setup:<br><span class="muted">${xEsc(m.bot_skipped)}</span></small>` : '<small class="muted">—</small>'}</td></tr>`).join("");
    box.innerHTML = `
      <div class="src-grid">${col("🤖 Bot trades", r.bot)}${col("🧑 Your own trades", r.manual)}</div>
      ${rows ? `<div class="table-scroll" style="margin-top:12px"><table><thead><tr><th>Your recent trades</th><th>P/L</th><th>Did the bot see it?</th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}
      <p class="muted abt-note">Last ${r.days} days, from your MT5 history. The "skipped" match is approximate (same pair and direction in the day before). A handful of trades says little either way — look for a pattern over weeks.</p>`;
  } catch (e) { box.innerHTML = `<div class="empty-state">Could not load: ${xEsc(e.message)}</div>`; }
}

/* ------------------- jargon helper: ⓘ next to technical terms ---------------- */
const JARGON = [
  [/200 EMA/i, "200 EMA"], [/\bEMA\b/, "EMA (moving average)"], [/\bATR\b/, "ATR"], [/\bADX\b/, "ADX"], [/\bRSI\b/, "RSI"],
  [/drawdown|max dip/i, "Drawdown"], [/win rate|win %/i, "Win rate"], [/profit factor/i, "Profit factor"], [/expectancy/i, "Expectancy"],
  [/avg r\b|total r\b|\bR:R\b|reward|\(R\)|net r\b/i, "Risk : Reward / R"], [/break-?even/i, "Break-even"], [/trailing/i, "Trailing stop"],
  [/spread/i, "Spread"], [/leverage/i, "Leverage"], [/margin/i, "Margin"], [/stop[- ]loss|\bSL\b/i, "Stop-loss (SL)"],
  [/take[- ]profit|\bTP\b/i, "Take-profit (TP)"], [/\bfib/i, "Fibonacci retracement"], [/regime/i, "Market regime"],
  [/support|resistance|\bS\/R\b/i, "Support"], [/confidence/i, "Confidence"], [/4-hour|\bH4\b|\bM15\b|\bM5\b|\bH1\b/, "Timeframes (M5, M15, H1, H4)"],
  [/backtest/i, "Backtest"], [/pullback/i, "Pullback"], [/breakout/i, "Breakout"], [/\bpips?\b/i, "Pip"], [/\blots?\b/i, "Lot"],
  [/slippage/i, "Slippage"], [/equity/i, "Equity curve"],
];
const JG_SEL = "th, .stat-label, .bc-row > span, legend, .lb-chip, .section-title h2, .abt-verdict b";
function jgScan() {
  document.querySelectorAll(JG_SEL).forEach((el) => {
    if (el.dataset.jg || el.closest("[hidden]") || el.querySelector(".jg")) return;
    const txt = (el.firstChild && el.firstChild.nodeType === 3 ? el.firstChild.textContent : el.textContent || "").trim();
    if (!txt || txt.length > 90) { return; }
    el.dataset.jg = "1";
    const hit = JARGON.find(([re]) => re.test(txt)); if (!hit) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "jg"; b.dataset.term = hit[1]; b.setAttribute("aria-label", `What is ${hit[1]}?`); b.textContent = "ⓘ";
    el.appendChild(b);
  });
}
function jgOpen(btn) {
  document.getElementById("jg-pop")?.remove();
  const term = btn.dataset.term, row = LEARN.find(([t]) => t === term); if (!row) return;
  const pop = document.createElement("div"); pop.id = "jg-pop";
  pop.innerHTML = `<b>${xEsc(row[0])}</b><p>${xEsc(row[1])}</p><button type="button" class="btn btn-ghost" data-more>More in Learn</button>`;
  document.body.appendChild(pop);
  const r = btn.getBoundingClientRect(), w = Math.min(320, window.innerWidth - 24);
  pop.style.width = w + "px";
  pop.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left - w / 2)) + "px";
  const below = r.bottom + 8, h = pop.offsetHeight;
  pop.style.top = (below + h > window.innerHeight - 12 ? Math.max(12, r.top - h - 8) : below) + "px";
  pop.querySelector("[data-more]").addEventListener("click", () => {
    pop.remove(); document.querySelector('.nav-link[data-view="learn"]')?.click();
    setTimeout(() => { const q = xEl("learn-q"); if (q) { q.value = term.split(" (")[0]; renderLearn(); } }, 80);
  });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest(".jg");
  if (b) { e.preventDefault(); e.stopPropagation(); jgOpen(b); return; }
  if (!e.target.closest("#jg-pop")) document.getElementById("jg-pop")?.remove();
}, true);
document.addEventListener("DOMContentLoaded", () => { setInterval(jgScan, 1500); setTimeout(jgScan, 600); });


/* ------------------------------ Connect MT5 (per-user bridge) ------------------------------ */
let cnTimer = null, cnPoll = null;
async function loadConnect() {
  const box = xEl("cn-card"); if (!box) return;
  let st;
  try { st = await api.bridgeStatus(); }
  catch (e) { box.innerHTML = `<div class="muted">Could not load: ${xEsc(e.message)}</div>`; return; }
  const dot = xEl("nav-conn"); if (dot) dot.hidden = !st.online;
  const badge = st.online ? `<span class="pill pill-green">Connected</span>` : st.paired ? `<span class="pill pill-amber">Linked · offline</span>` : `<span class="pill">Not linked</span>`;
  const real = st.account_type && st.account_type !== "demo";
  const info = st.online ? `
    <div class="opp-row"><span class="muted">Broker server</span><strong>${xEsc(st.server || "—")}</strong></div>
    <div class="opp-row"><span class="muted">MT5 login</span><strong>${xEsc(st.login ?? "—")}</strong></div>
    <div class="opp-row"><span class="muted">Account type</span><strong>${xEsc(st.account_type || "—")}${real ? " ⚠" : ""}</strong></div>` : "";
  const off = st.paired && !st.online ? `<p class="muted" style="line-height:1.55">Your bridge isn't responding${st.last_seen_s != null ? ` (last seen ${Math.round(st.last_seen_s / 60)} min ago)` : ""}. Check that the computer is on and awake, MT5 is open and logged in, and the QUANTIS Bridge is running.</p>` : "";
  const dis = !st.enabled ? `<p class="muted">MT5 connections are not switched on at the server yet.</p>` : "";
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h2 style="margin:0">Your MT5 connection</h2>${badge}</div>
    ${dis}${info}${off}
    <p class="muted" style="line-height:1.55">Each person links their <b>own</b> MT5 account. The bot only ever sees and trades the account linked here, never anyone else's. Start with a <b>demo</b> account.</p>
    <ol class="muted" style="line-height:1.8;padding-left:20px">
      <li>On a Windows computer, open MetaTrader 5 and log in to your account.</li>
      <li>Press <b>Get pairing code</b> below.</li>
      <li>Run <b>Install QUANTIS Bridge.bat</b> on that computer and type the code.</li>
    </ol>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <button type="button" class="btn btn-primary" id="cn-pair" ${st.enabled ? "" : "disabled"}>Get pairing code</button>
      ${st.paired ? `<button type="button" class="btn btn-ghost" id="cn-off">Disconnect</button>` : ""}
    </div>
    <div id="cn-box" hidden style="margin-top:14px;text-align:center;padding:14px;border:1px dashed var(--border-strong);border-radius:10px">
      <div id="cn-code" style="font:700 30px/1.1 var(--font-mono);letter-spacing:4px;user-select:all"></div>
      <div class="muted" style="font-size:12.5px;margin-top:8px">Expires in <b id="cn-left">10:00</b> · works once</div>
    </div>`;
  xEl("cn-pair").onclick = async (ev) => {
    ev.target.disabled = true;
    try {
      const r = await api.bridgePair();
      xEl("cn-code").textContent = r.code; xEl("cn-box").hidden = false;
      let left = r.expires_in; clearInterval(cnTimer);
      const draw = () => { if (left <= 0) { clearInterval(cnTimer); xEl("cn-box").hidden = true; return; } xEl("cn-left").textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`; left -= 1; };
      draw(); cnTimer = setInterval(draw, 1000);
      clearInterval(cnPoll); let n = 0;                                   // watch for the bridge to come online
      cnPoll = setInterval(async () => { if (++n > 60 || currentView !== "connect") return clearInterval(cnPoll); try { const s = await api.bridgeStatus(); if (s.online) { clearInterval(cnPoll); clearInterval(cnTimer); loadConnect(); } } catch (_) {} }, 5000);
    } catch (e) { alert(e.message); } finally { ev.target.disabled = false; }
  };
  const off2 = xEl("cn-off");
  if (off2) off2.onclick = async () => { if (!confirm("Disconnect your MT5? The bridge will stop working until you link it again.")) return; try { await api.bridgeDisconnect(); } catch (e) { alert(e.message); } loadConnect(); };
}


/* ------------------------------ "Why isn't it trading?" ------------------------------ */
document.addEventListener("click", async (ev) => {
  if (ev.target.id !== "dg-run") return;
  const btn = ev.target, out = xEl("dg-out"); btn.disabled = true; btn.textContent = "Checking…";
  out.innerHTML = `<div class="muted">Reading prices and rules for every pair…</div>`;
  try {
    const r = await api.botDiagnose();
    const rows = (r.pairs || []).map((p) => {
      const why = p.error ? `error: ${xEsc(p.error)}` : (p.blocked_by && p.blocked_by.length ? xEsc(p.blocked_by.join("; ")) : "<b>nothing blocks it</b>");
      const bad = p.data && Object.values(p.data).some((d) => !d.ok);
      return `<tr><td><b>${xEsc(p.symbol)}</b>${p.enabled === false ? ' <span class="muted">(off)</span>' : ""}</td>
        <td>${xEsc(p.direction || "—")} ${p.confidence != null ? p.confidence + "%" : ""}</td>
        <td class="muted">${xEsc(p.regime || "")}${p.adx != null ? " · ADX " + p.adx : ""}</td>
        <td>${bad ? "⚠ data issue · " : ""}${why}</td></tr>`;
    }).join("");
    const b = r.bridge || {};
    out.innerHTML = `
      <div style="padding:12px 14px;border:1px solid var(--border-strong);border-radius:10px;line-height:1.55"><b>${xEsc(r.verdict)}</b></div>
      <p class="muted" style="margin:10px 0 6px;font-size:12.5px">Bot ${r.bot_running ? "is ON" : "is OFF"} · MT5 for your account ${b.your_bridge_online ? "online" : "offline"}${b.mode ? " · mode " + xEsc(b.mode) : ""}</p>
      ${rows ? `<div style="overflow-x:auto"><table class="table" style="width:100%"><thead><tr><th>Pair</th><th>Signal</th><th>Market</th><th>What holds it back</th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}`;
  } catch (e) { out.innerHTML = `<div class="muted">Could not run the check: ${xEsc(e.message)}</div>`; }
  finally { btn.disabled = false; btn.textContent = "Check now"; }
});
