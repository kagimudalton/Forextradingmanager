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
  else if (!s.data_live) { msg = "MT5 bridge is offline — live prices and P/L are paused. Trades stay protected by their stop-loss and take-profit."; }
  banner.hidden = !msg;
  if (msg) { banner.dataset.k = kind; banner.textContent = msg; }

  // ----- status badge -----
  const key = s.running ? (c.state && LB_STATES[c.state] ? c.state : "running") : "stopped";
  const badge = lbEl("lb-badge");
  badge.dataset.s = key === "stopped" ? "stopped" : (key === "weekend" ? "paused" : (key === "trading" || key === "signal" ? "active" : "running"));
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
    body.innerHTML = `<tr><td colspan="9" class="empty-state">${s.running ? "No open bot trades. The bot is waiting for a strong signal." : "No open bot trades."}</td></tr>`;
  } else {
    body.innerHTML = trades.map((t) => {
      const maxMin = (t.max_hours || 8) * 60;
      const pct = t.age_min == null ? 0 : Math.min(100, Math.round((t.age_min / maxMin) * 100));
      const age = t.age_min == null ? "—" : t.age_min >= 60 ? `${Math.floor(t.age_min / 60)}h ${t.age_min % 60}m` : `${t.age_min}m`;
      return `<tr>
        <td><strong>${lbEsc(t.symbol)}</strong></td>
        <td><span class="opp-dir ${lbEsc(t.type)}">${lbEsc(t.type)}</span></td>
        <td>${lbEsc(t.volume)}</td>
        <td>${t.open_price ?? "—"}</td>
        <td>${t.current_price ?? "—"}</td>
        <td class="${lbCls(t.profit)}"><strong>${lbSigned(t.profit)}</strong></td>
        <td class="muted lb-sltp">${t.sl ?? "—"} / ${t.tp ?? "—"}</td>
        <td><div class="lb-age"><span>${age}</span><div class="lb-bar sm" title="Auto-closes after ${t.max_hours}h"><i style="width:${pct}%"></i></div></div></td>
        <td>${t.ticket ? `<button class="btn btn-ghost" data-lb-close="${t.ticket}">Close</button>` : ""}</td>
      </tr>`;
    }).join("");
    body.querySelectorAll("[data-lb-close]").forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      try { await api.tradeClose(Number(b.dataset.lbClose)); showToast("Trade closed", "success"); await liveBotRefresh(); }
      catch (err) { showToast(err.message, "error"); b.disabled = false; }
    }));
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
      <p class="muted lb-sig-note">${hit ? "Above the bot's threshold" : `Needs ${c.threshold}% to trade`} · ${c.scanned || 0} symbols scanned</p>`;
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
