/* livebot.js — the "Live Bot" window: what the auto-trading bot is doing right
   now, for the signed-in user only. Polls /bot/live every 3 seconds while the
   tab is open and visible; a 1-second timer animates the next-scan countdown. */

const LB_POLL_MS = 3000;
let lbSnap = null;
let lbFetchedAt = 0;
let lbBusy = false;

const lbEsc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const lbEl = (id) => document.getElementById(id);
const lbSigned = (n) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${Number(n).toFixed(2)}`);
const lbCls = (n) => (n == null ? "" : n >= 0 ? "up" : "down");

const LB_STATES = {
  running:  { label: "Running",        note: "" },
  scanning: { label: "Scanning",       note: "" },
  waiting:  { label: "Waiting",        note: "" },
  signal:   { label: "Strong signal",  note: "" },
  trading:  { label: "Trade placed",   note: "" },
  weekend:  { label: "Weekend pause",  note: "" },
  offline:  { label: "Bridge offline", note: "" },
  idle:     { label: "Running",        note: "" },
  stopped:  { label: "Stopped",        note: "" },
};

async function liveBotRefresh() {
  if (lbBusy) return;
  lbBusy = true;
  try {
    lbSnap = await api.botLive();
    lbFetchedAt = Date.now();
    lbRender();
    lbNavDot(lbSnap.running);
  } catch (err) {
    const banner = lbEl("lb-banner");
    if (banner) { banner.hidden = false; banner.dataset.k = "error"; banner.textContent = `Could not load the live view: ${err.message}`; }
  } finally { lbBusy = false; }
}

function lbNavDot(running) {
  const d = lbEl("nav-live");
  if (d) d.hidden = !running;
}

function lbRender() {
  const s = lbSnap;
  if (!s) return;
  const c = s.cycle || {};

  // ----- banner -----
  const banner = lbEl("lb-banner");
  let msg = null, kind = "warn";
  if (s.mode === "mock") { msg = "Demo data mode — no real broker is connected, so these numbers are simulated."; kind = "info"; }
  else if (!s.data_live) { msg = "Your MT5 bridge is offline (or not linked yet — see Connect MT5 in the menu). Live prices and P/L are paused. Trades stay protected by their stop-loss and take-profit."; }
  banner.hidden = !msg;
  if (msg) { banner.dataset.k = kind; banner.textContent = msg; }

  // ----- status badge -----
  const key = s.running ? (c.state && LB_STATES[c.state] ? c.state : "running") : "stopped";
  const badge = lbEl("lb-badge");
  badge.dataset.s = key === "stopped" ? "stopped" : (key === "weekend" || key === "offline" ? "paused" : (key === "trading" || key === "signal" ? "active" : "running"));
  lbEl("lb-badge-text").textContent = LB_STATES[key].label;
  lbEl("lb-note").textContent = c.note || (s.running ? "Bot is running" : "Bot is stopped");
  lbEl("lb-start").disabled = !!s.running;
  lbEl("lb-stop").disabled = !s.running && !(s.open_trades || []).length;

  // ----- stats -----
  const st = s.stats || {};
  lbEl("lb-open").textContent = (s.open_trades || []).length;
  const op = lbEl("lb-openpnl"); op.textContent = (s.open_trades || []).some((t) => t.profit != null) ? lbSigned(st.open_pnl) : "—"; op.className = `stat-value ${lbCls(st.open_pnl)}`;
  lbEl("lb-opened").textContent = st.opened_today ?? 0;
  lbEl("lb-closed").textContent = st.closed_today ?? 0;
  lbEl("lb-closed-sub").textContent = st.closed_today ? `${st.wins_today} win${st.wins_today === 1 ? "" : "s"}` : "";
  const pl = lbEl("lb-pnl"); pl.textContent = lbSigned(st.pnl_today); pl.className = `stat-value ${lbCls(st.pnl_today)}`;

  // ----- trades table -----
  const body = lbEl("lb-trades");
  const trades = s.open_trades || [];
  if (!trades.length) {
    body.innerHTML = `<div class="empty-state card">${s.running ? "No open bot trades. The bot is waiting for a strong signal." : "No open bot trades."}</div>`;
  } else {
    body.innerHTML = trades.map((t) => {
      const maxMin = (t.max_hours || 8) * 60;
      const pct = t.age_min == null ? 0 : Math.min(100, Math.round((t.age_min / maxMin) * 100));
      const age = t.age_min == null ? "—" : t.age_min >= 60 ? `${Math.floor(t.age_min / 60)}h ${t.age_min % 60}m` : `${t.age_min}m`;
      const strat = t.strategy ? lbEsc(String(t.strategy).replace("QUANTIS Adaptive · ", "")) : "";
      const chips = [
        t.confidence != null ? `<span class="lb-chip">${t.confidence}% conf</span>` : "",
        t.rr ? `<span class="lb-chip">RR 1:${Number(t.rr).toFixed(1)}</span>` : "",
        t.regime ? `<span class="lb-chip">${lbEsc(String(t.regime).toLowerCase())}</span>` : "",
        t.breakeven ? `<span class="lb-chip ok" title="Stop moved to entry (+ a small lock)">🔒 break-even</span>` : "",
        t.trailing ? `<span class="lb-chip ok" title="Stop follows price">↗ trailing</span>` : "",
      ].join("");
      const rn = t.r_now == null ? "" : `<small class="${lbCls(t.r_now)}">${t.r_now >= 0 ? "+" : ""}${Number(t.r_now).toFixed(2)}R</small>`;
      // ruler: stop on the left, target on the right, entry tick, live price marker
      let ruler = "";
      const sl = Number(t.sl), tp = Number(t.tp), en = Number(t.open_price), px = Number(t.current_price);
      if (t.sl && t.tp && t.open_price && Math.abs(tp - sl) > 0) {
        const buy = t.type === "BUY";
        const pos = (p) => Math.max(0, Math.min(100, (buy ? (p - sl) / (tp - sl) : (sl - p) / (sl - tp)) * 100));
        const e = pos(en), m = t.current_price != null ? pos(px) : null;
        ruler = `<div class="lb-ruler" title="Stop loss on the left, take profit on the right">
          <div class="lb-ruler-track"><i class="lo" style="width:${e}%"></i><i class="hi" style="left:${e}%;width:${100 - e}%"></i><u class="en" style="left:${e}%"></u>${m == null ? "" : `<b class="px" style="left:${m}%"></b>`}</div>
          <div class="lb-ruler-lbl"><span class="down">SL ${t.sl}</span><span class="up">TP ${t.tp}</span></div></div>`;
      }
      return `<article class="card lb-tcard">
        <header>
          <div><strong>${lbEsc(t.symbol)}</strong> <span class="opp-dir ${lbEsc(t.type)}">${lbEsc(t.type)}</span>
            <small class="muted"> ${lbEsc(t.volume)} lots · ${age}</small>${strat ? `<small class="lb-strat" title="${lbEsc((t.reasons || []).join(" • "))}">${strat}</small>` : ""}</div>
          <div class="lb-tpl ${lbCls(t.profit)}"><strong>${lbSigned(t.profit)}</strong>${rn}</div>
        </header>
        ${ruler}
        <div class="lb-chips">${chips}</div>
        <footer>
          <div class="lb-age" title="Auto-closes after ${t.max_hours}h"><div class="lb-bar sm"><i style="width:${pct}%"></i></div></div>
          <div class="lb-acts">${t.id ? `<button class="btn btn-ghost" data-lb-adj="${t.id}">SL/TP</button>` : ""}${t.ticket ? `<button class="btn btn-ghost" data-lb-close="${t.ticket}">Close</button>` : ""}</div>
        </footer>
      </article>`;
    }).join("");
    body.querySelectorAll("[data-lb-close]").forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      try { await api.tradeClose(Number(b.dataset.lbClose)); showToast("Trade closed", "success"); await liveBotRefresh(); }
      catch (err) { showToast(err.message, "error"); b.disabled = false; }
    }));
    body.querySelectorAll("[data-lb-adj]").forEach((b) => b.addEventListener("click", () => lbAdjust(Number(b.dataset.lbAdj))));
  }

  // ----- scanner card -----
  const box = lbEl("lb-signal");
  const best = c.best;
  if (!best) {
    box.innerHTML = `<div class="empty-state">${s.running ? "Waiting for the first scan…" : "Start the bot to begin scanning."}</div>`;
  } else {
    const hit = best.direction !== "HOLD" && best.confidence >= c.threshold;
    box.innerHTML = `
      <div class="lb-sig-top">
        <div><strong class="lb-sig-sym">${lbEsc(best.symbol)}</strong> <span class="opp-dir ${lbEsc(best.direction)}">${lbEsc(best.direction)}</span></div>
        <span class="lb-sig-pct ${hit ? "up" : ""}">${best.confidence}%</span>
      </div>
      <div class="lb-meter"><i style="width:${Math.min(100, best.confidence)}%" class="${hit ? "hit" : ""}"></i><u style="left:${c.threshold}%" title="Bot acts at ${c.threshold}%"></u></div>
      <p class="muted lb-sig-note">${hit ? "Above the bot's threshold" : `Needs ${c.threshold}% to trade`} · ${c.scanned || 0} symbols scanned</p>
      ${best.setup ? `<p class="lb-sig-setup">Setup: <b>${lbEsc(best.setup)}</b> · 1h trend <b class="tr-${lbEsc(best.trend_label)}">${lbEsc(best.trend_label || "—")}</b> · ${lbEsc(best.regime || "")}</p>` : ""}
      ${(c.signals || []).length ? `<ul class="lb-sigs">${c.signals.map((x) => `<li><b>${lbEsc(x.symbol)}</b><span class="tr-${lbEsc(x.trend_label)}">${x.trend_label === "UPTREND" ? "▲" : x.trend_label === "DOWNTREND" ? "▼" : "◆"} ${lbEsc((x.trend_label || "").toLowerCase())}</span><em>${x.direction !== "HOLD" ? `${lbEsc(x.direction)} ${x.confidence}%` : "hold"}</em></li>`).join("")}</ul>` : ""}`;
  }

  // ----- risk status -----
  const rk = lbEl("lb-risk"), r = s.risk;
  if (!r || !s.running && !(s.open_trades || []).length && !r.blocked) { rk.hidden = true; }
  else {
    rk.hidden = false;
    const used = r.day_limit ? Math.max(0, Math.min(100, (-Math.min(0, r.day_pnl) / r.day_limit) * 100)) : 0;
    rk.dataset.k = r.blocked ? "blocked" : r.recovery_mode ? "recovery" : "ok";
    rk.innerHTML = `
      <div class="lb-risk-row">
        <div><span class="lb-risk-k">Today vs loss limit</span><b class="${lbCls(r.day_pnl)}">${lbSigned(r.day_pnl)}</b> <span class="muted">/ −${Number(r.day_limit || 0).toFixed(2)} max</span>
          <div class="lb-bar sm"><i class="lb-risk-bar" style="width:${used}%"></i></div></div>
        <div><span class="lb-risk-k">Trades today</span><b>${r.opened_today}</b> <span class="muted">/ ${r.max_trades_day}</span></div>
        <div><span class="lb-risk-k">Loss streak</span><b class="${r.streak ? "down" : ""}">${r.streak}</b></div>
        <div><span class="lb-risk-k">Mode</span><b>${r.blocked ? "Paused" : r.recovery_mode ? "Recovery (half size)" : "Normal"}</b></div>
      </div>
      ${r.blocked ? `<p class="lb-risk-why">⛔ ${lbEsc(r.blocked)}</p>` : r.recovery_mode ? `<p class="lb-risk-why">After a loss today the bot trades at reduced size until it recovers.</p>` : ""}`;
  }

  // ----- feed -----
  const feed = lbEl("lb-feed");
  const events = s.events || [];
  if (!events.length) {
    feed.innerHTML = `<li class="empty-state">No activity yet.</li>`;
  } else {
    feed.innerHTML = events.map((e) => {
      const t = new Date(e.ts * 1000);
      const hh = t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      return `<li class="lb-ev ${lbEsc(e.level)}"><i></i><div><span>${lbEsc(e.text)}</span><time>${hh}</time></div></li>`;
    }).join("");
  }
}

/* 1-second tick: countdown + progress bar between polls. */
function lbTick() {
  if (!lbSnap || currentView !== "livebot") return;
  const c = lbSnap.cycle || {};
  const nextEl = lbEl("lb-next"), bar = lbEl("lb-next-bar"), last = lbEl("lb-last");
  if (!lbSnap.running) {
    nextEl.textContent = "—"; bar.style.width = "0%"; last.textContent = "Bot is stopped";
    return;
  }
  const elapsed = (Date.now() - lbFetchedAt) / 1000;
  if (c.next_in == null) { nextEl.textContent = "soon"; bar.style.width = "0%"; }
  else {
    const left = Math.max(0, Math.round(c.next_in - elapsed));
    nextEl.textContent = left > 0 ? `${left}s` : "scanning…";
    bar.style.width = `${Math.max(0, Math.min(100, ((c.interval - left) / c.interval) * 100))}%`;
  }
  last.textContent = c.last_ago == null ? "No scan yet" : `Last scan ${Math.round(c.last_ago + elapsed)}s ago`;
}

document.addEventListener("DOMContentLoaded", () => {
  const start = lbEl("lb-start"), stop = lbEl("lb-stop");
  if (start) start.addEventListener("click", (e) => startBot(e.currentTarget));
  if (stop) stop.addEventListener("click", (e) => stopBotAndClose(e.currentTarget));

  setInterval(() => { if (currentView === "livebot" && !document.hidden) liveBotRefresh(); }, LB_POLL_MS);
  setInterval(lbTick, 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && currentView === "livebot") liveBotRefresh(); });

  // Light-weight: keep the sidebar's green dot accurate from any tab.
  const probe = async () => { try { lbNavDot((await api.botStatus()).running); } catch (_) {} };
  probe();
  setInterval(probe, 20000);
});


/* ---------- adjust SL / TP of one trade ---------- */
function lbAdjust(id) {
  const t = ((lbSnap && lbSnap.open_trades) || []).find((x) => x.id === id);
  if (!t) return;
  document.getElementById("lb-modal")?.remove();
  const m = document.createElement("div");
  m.id = "lb-modal"; m.className = "lb-modal";
  m.innerHTML = `<form class="card lb-modal-box">
    <h3>Adjust ${lbEsc(t.symbol)} ${lbEsc(t.type)}</h3>
    <p class="muted">Entry ${t.open_price} · now ${t.current_price ?? "—"}. Leave a box empty to keep it unchanged. The bot's trailing stop only ever moves the stop in your favour, so it will not undo a tighter stop you set.</p>
    <label>Stop loss<input name="sl" type="number" step="any" value="${t.sl ?? ""}" inputmode="decimal"></label>
    <label>Take profit<input name="tp" type="number" step="any" value="${t.tp ?? ""}" inputmode="decimal"></label>
    <div class="lb-modal-btns"><button type="button" class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-warning" type="submit">Save</button></div>
    <p class="lb-modal-err" hidden></p></form>`;
  document.body.appendChild(m);
  const f = m.querySelector("form"), err = m.querySelector(".lb-modal-err");
  m.addEventListener("click", (e) => { if (e.target === m || e.target.hasAttribute("data-x")) m.remove(); });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const sl = f.sl.value === "" ? null : Number(f.sl.value), tp = f.tp.value === "" ? null : Number(f.tp.value);
    const changed = { sl: sl !== null && sl !== t.sl ? sl : null, tp: tp !== null && tp !== t.tp ? tp : null };
    if (changed.sl === null && changed.tp === null) { m.remove(); return; }
    f.querySelector("[type=submit]").disabled = true;
    try { await api.tradeModify(id, changed.sl, changed.tp); showToast("Stop/target updated", "success"); m.remove(); liveBotRefresh(); }
    catch (ex) { err.hidden = false; err.textContent = ex.message; f.querySelector("[type=submit]").disabled = false; }
  });
}

/* ---------- bot settings panel ---------- */
const BC = { loaded: false, fields: [], cfg: {}, defaults: {} };
const BC_GROUPS = [
  ["Entries", ["min_confidence", "ema200_filter", "h4_filter", "sessions_only", "avoid_news", "trade_ranges"]],
  ["Pairs the bot may trade", ["trade_xauusd", "trade_eurusd", "trade_gbpusd", "trade_usdjpy", "trade_nas100", "trade_btcusd"]],
  ["Risk & reward", ["rr_target", "min_rr", "sl_atr_mult"]],
  ["Trade management", ["breakeven", "breakeven_at_r", "trailing", "trail_start_r", "trail_atr_mult", "max_hours", "stale_hours"]],
  ["Safety net", ["daily_loss_pct", "max_trades_day", "max_open", "loss_streak_pause", "pause_minutes", "symbol_cooldown_h", "recovery_risk"]],
];
async function bcLoad() {
  const r = await api.botConfig();
  BC.fields = r.fields; BC.cfg = r.config; BC.defaults = r.defaults; BC.loaded = true;
  bcRender();
}
function bcRender() {
  const f = lbEl("bc-form"), by = Object.fromEntries(BC.fields.map((x) => [x.key, x]));
  f.innerHTML = BC_GROUPS.map(([g, keys]) => `<fieldset><legend>${g}</legend>${keys.filter((k) => by[k]).map((k) => {
    const x = by[k], v = BC.cfg[k];
    return x.type === "bool"
      ? `<label class="bc-row bc-bool"><span>${lbEsc(x.label)}</span><input type="checkbox" name="${k}" ${v ? "checked" : ""}></label>`
      : `<label class="bc-row"><span>${lbEsc(x.label)}<small>${x.min} – ${x.max}</small></span><input type="number" name="${k}" value="${v}" min="${x.min}" max="${x.max}" step="${x.type === "int" ? 1 : "any"}" inputmode="decimal"></label>`;
  }).join("")}</fieldset>`).join("") +
    `<div class="bc-btns"><button type="button" class="btn btn-ghost" id="bc-reset">Reset to safe defaults</button><button class="btn btn-warning" type="submit">Save settings</button></div>
     <p class="muted bc-note">Values outside the allowed range are clamped. Lower risk settings are always accepted; there is no setting that guarantees profit.</p>`;
}
document.addEventListener("DOMContentLoaded", () => {
  const tg = lbEl("bc-toggle"), f = lbEl("bc-form"); if (!tg || !f) return;
  tg.addEventListener("click", async () => {
    f.hidden = !f.hidden; tg.textContent = f.hidden ? "Edit" : "Close";
    if (!f.hidden && !BC.loaded) { try { await bcLoad(); } catch (e) { showToast(e.message, "error"); f.hidden = true; tg.textContent = "Edit"; } }
  });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const out = {};
    BC.fields.forEach((x) => { const el = f.elements[x.key]; if (el) out[x.key] = x.type === "bool" ? el.checked : Number(el.value); });
    try { const r = await api.saveBotConfig(out); BC.cfg = r.config; bcRender(); showToast("Bot settings saved", "success"); }
    catch (ex) { showToast(ex.message, "error"); }
  });
  f.addEventListener("click", async (e) => {
    if (e.target.id !== "bc-reset") return;
    try { const r = await api.resetBotConfig(); BC.cfg = r.config; bcRender(); showToast("Settings reset", "success"); }
    catch (ex) { showToast(ex.message, "error"); }
  });
});
