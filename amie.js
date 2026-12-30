/* AMIE page: decisions, paper account, fundamentals, validation, controls. Research and PAPER trading only. */
const amEsc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const amModeName = { scalp: "Scalping", day: "Day trading", swing: "Swing", no_trade: "No trade" };
const amPill = (m) => `<span class="am-mode ${amEsc(m)}">${amEsc(amModeName[m] || m || "—")}</span>`;
let amTab = "decisions";

function amShow(name) {
  amTab = name;
  document.querySelectorAll("#am-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.am === name));
  document.querySelectorAll(".am-pane").forEach((p) => (p.hidden = p.id !== "am-" + name));
  ({ decisions: amDecisions, paper: amPaper, funds: amFunds, validate: amValidate, audit: amAudit }[name])();
}
document.addEventListener("click", (ev) => { const b = ev.target.closest("#am-tabs button"); if (b) amShow(b.dataset.am); });
async function loadAmie() { amBanner(); amShow(amTab); }
async function amBanner() {
  const b = amEl("am-banner");
  try {
    const x = await api.amieExec();
    const acct = x.online ? `Connected account: <b>${amEsc(x.account_type)}</b>` : "MT5 bridge offline";
    if (x.mode === "off") b.innerHTML = `AMIE is in <b>research mode</b>: it decides and records, but sends no orders (the classic bot is in charge). ${acct}. <a href="#" id="am-exec-open">Let AMIE trade my demo account</a>`;
    else b.innerHTML = `AMIE execution: <b>${x.mode.toUpperCase()}</b> · ${acct} · ${x.sending_allowed ? "orders allowed" : "orders blocked: " + amEsc(x.blocked_because || "")}. <a href="#" id="am-exec-open">Change</a>`;
  } catch (e) { b.textContent = "AMIE: could not read execution mode (" + e.message + ")"; }
}
document.addEventListener("click", async (ev) => {
  if (!ev.target.closest("#am-exec-open")) return;
  ev.preventDefault();
  let x; try { x = await api.amieExec(); } catch (e) { return alert(e.message); }
  const ans = prompt(`AMIE execution mode (now: ${x.mode}).\n\noff  = research only, classic bot decides\ndemo = AMIE trades your DEMO account (blocked unless MT5 says demo)\nlive = real money; locked until AMIE closes ${x.live_unlock_at} demo trades (you have ${x.demo_trades_closed})\n\nType off, demo or live:`, x.mode === "off" ? "demo" : x.mode);
  if (ans === null) return;
  const mode = ans.trim().toLowerCase();
  let confirm = "";
  if (mode === "live") { confirm = prompt(`Real money. Bridge must also have ALLOW_LIVE=1. Type exactly:\n${x.live_confirm_text}`) || ""; }
  try { await api.amieSetExec(mode, confirm); } catch (e) { alert(e.message); }
  amBanner();
});

async function amDecisions() {
  const box = amEl("am-decisions");
  try {
    const [st, d] = await Promise.all([api.amieStatus(), api.amieDecisions(40)]);
    const rows = d.decisions.map((x) => `<div class="am-dec">
      <div>${amPill(x.selected_mode)} <b>${amEsc(x.instrument)}</b> · ${amEsc((x.regime || "").replace(/_/g, " ").toLowerCase())} <span class="muted">(confidence ${Math.round((x.regime_confidence || 0) * 100)}%)</span> <span class="muted" style="float:right">${amEsc((x.decision_time || "").replace("T", " ").replace("Z", ""))}</span></div>
      <div>${amEsc(x.reason)}</div>
      ${x.entry_plan && x.entry_plan.type && x.entry_plan.type !== "none" ? `<div class="muted">Entry plan: ${amEsc(x.entry_plan.type)} at ${amEsc(x.entry_plan.ideal_entry)} — ${amEsc(x.entry_plan.why)}</div>` : ""}
      ${x.conflicts && x.conflicts.length ? `<div class="muted">Conflicts: ${amEsc(x.conflicts.join("; "))}</div>` : ""}
      <div class="muted">Technical: ${amEsc(x.technical_summary)}</div>
      <div class="muted">Data: ${amEsc(x.data_quality)} · Fundamentals: ${amEsc((x.fundamental_summary || "").slice(0, 160))}</div></div>`).join("");
    box.innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><h2 style="margin:0">What AMIE decided, and why</h2>
      <button type="button" class="btn btn-primary" id="am-eval">Evaluate now</button></div>
      <p class="muted">AMIE looks at each pair, names the market regime, and chooses scalping, day trading, swing — or <b>no trade</b>. It never switches because of a recent loss. Account is <b>${amEsc(st.paper_state.replace("_", " "))}</b>.</p>
      ${rows || '<div class="muted">No decisions yet. Press “Evaluate now”, or start the simulation account (or switch AMIE to demo) and it runs every 5 minutes.</div>'}`;
    amEl("am-eval").onclick = async (e) => { e.target.disabled = true; e.target.textContent = "Evaluating…"; try { await api.amieEvaluate(); } catch (er) { alert(er.message); } amDecisions(); };
  } catch (e) { box.innerHTML = `<div class="muted">Could not load: ${amEsc(e.message)}</div>`; }
}

const amM = (m) => !m || !m.trades ? '<span class="muted">no trades</span>' : `${m.trades} trades · win ${m.win_rate}% · ${m.expectancy_r}R each · PF ${m.profit_factor ?? "—"} · total ${m.total_r}R · max dip ${m.max_drawdown_r}R`;
async function amPaper() {
  const box = amEl("am-paper");
  try {
    const r = await api.amiePaper(), a = r.account;
    const grp = (o) => Object.entries(o || {}).map(([k, v]) => `<div class="am-dec"><b>${amEsc(k)}</b> — ${amM(v)}</div>`).join("") || '<div class="muted">nothing yet</div>';
    const pend = (r.pending || []).map((o) => `<div class="am-dec">⏳ ${amEsc(o.direction)} ${amEsc(o.instrument)} (${amPill(o.mode)}) ${amEsc(o.note)} at ${o.entry} · SL ${o.sl} · TP ${o.tp} <button type="button" class="btn btn-ghost" data-am-reject="${o.id}">Reject</button></div>`).join("");
    const open = (r.open || []).map((p) => `<div class="am-dec">▶ ${amEsc(p.direction)} ${amEsc(p.instrument)} (${amPill(p.mode)}) from ${p.entry} · SL ${p.sl} · TP ${p.tp}${p.be ? " · break-even" : ""} <button type="button" class="btn btn-ghost" data-am-close="${p.id}">Close</button></div>`).join("");
    const closed = (r.recent_closed || []).map((p) => `<div class="am-dec">${p.r >= 0 ? "✅" : "❌"} ${amEsc(p.direction)} ${amEsc(p.instrument)} ${amPill(p.mode)} ${(+p.r).toFixed(2)}R · ${amEsc(p.reason)}</div>`).join("");
    box.innerHTML = `<h2 style="margin-top:0">Simulation account <span class="am-mode no_trade">${amEsc(a.state.replace("_", " "))}</span></h2>
      <p style="font-size:22px;margin:4px 0"><b>$${a.balance.toFixed(2)}</b> <span class="muted" style="font-size:13px">virtual · started at $${a.start_balance}</span></p>
      <p class="muted">Overall: ${amM(r.overall)}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">
        ${a.state === "running" ? '<button type="button" class="btn btn-ghost" data-am-act="pause">Pause</button>' : '<button type="button" class="btn btn-primary" data-am-act="start">Start simulation</button>'}
        <button type="button" class="btn btn-ghost" data-am-act="emergency-stop">Emergency stop</button>
        <button type="button" class="btn btn-ghost" data-am-act="reset">Reset account</button></div>
      <h3>Pending orders</h3>${pend || '<div class="muted">none</div>'}
      <h3>Open positions</h3>${open || '<div class="muted">none</div>'}
      <h3>By research mode</h3>${grp(r.by_mode)}<h3>By market regime</h3>${grp(r.by_regime)}<h3>By pair</h3>${grp(r.by_instrument)}
      <h3>Recent closed</h3>${closed || '<div class="muted">none</div>'}<p class="muted">${amEsc(r.note)}</p>`;
  } catch (e) { box.innerHTML = `<div class="muted">Could not load: ${amEsc(e.message)}</div>`; }
}
document.addEventListener("click", async (ev) => {
  const t = ev.target, act = t.dataset && t.dataset.amAct, rej = t.dataset && t.dataset.amReject, cl = t.dataset && t.dataset.amClose;
  if (!act && !rej && !cl) return;
  const why = (act === "emergency-stop" || act === "reset") ? prompt(act === "reset" ? "Reset the simulation account? Optional reason:" : "Emergency stop: closes every simulated position and locks the account. Reason (optional):") : (rej || cl ? prompt("Reason (optional):") : "");
  if (why === null) return;
  try { await (act ? api.amieAct(act, why) : rej ? api.amieAct("reject", why, rej) : api.amieAct("close", why, cl)); } catch (e) { alert(e.message); }
  amPaper();
});

async function amFunds() {
  const box = amEl("am-funds");
  try {
    const r = await api.amieFundamentals();
    const rows = r.events.map((e) => `<tr><td>${amEsc((e.scheduled_at || "").replace("T", " ").replace("Z", ""))}</td><td>${amEsc(e.currency)}</td><td>${amEsc(e.indicator)}</td>
      <td>${amEsc(e.actual ?? "—")}</td><td>${amEsc(e.forecast ?? "—")}</td><td>${amEsc(e.previous ?? "—")}</td><td class="muted">${amEsc(e.impact || "")}</td>
      <td class="muted">${e.implication && e.implication.surprise ? amEsc(e.implication.surprise.result + " · " + e.implication.direction.replace(/_/g, " ")) : ""}</td><td class="muted">${amEsc(e.data_status)}</td></tr>`).join("");
    box.innerHTML = `<h2 style="margin-top:0">Fundamental events</h2><p class="muted">Stored with source and retrieval time; revisions are kept. Last retrieved: ${amEsc(r.last_retrieved || "never")}. The “reading” column is a rule-of-thumb with uncertainty, not advice.</p>
      ${rows ? `<div style="overflow-x:auto"><table class="table" style="width:100%"><thead><tr><th>When (UTC)</th><th>Cur</th><th>Indicator</th><th>Actual</th><th>Forecast</th><th>Prev</th><th>Impact</th><th>Reading</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="muted">No events stored yet. They are fetched automatically every 30 minutes while the server is awake.</div>'}`;
  } catch (e) { box.innerHTML = `<div class="muted">Could not load: ${amEsc(e.message)}</div>`; }
}

function amValidate() {
  const box = amEl("am-validate");
  if (box.dataset.ready) return;
  box.dataset.ready = "1";
  box.innerHTML = `<h2 style="margin-top:0">Validation: does choosing the mode beat fixed modes?</h2>
    <p class="muted">Walk-forward test on unseen windows plus a final hold-out that is never used to choose anything, with a double-cost stress run. Needs your MT5 bridge online. Takes up to a minute.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><select id="am-vs"><option>EURUSD</option><option>GBPUSD</option><option>USDJPY</option><option>XAUUSD</option><option>NAS100</option><option>BTCUSD</option></select>
    <select id="am-vd"><option value="30">30 days</option><option value="45" selected>45 days</option><option value="60">60 days</option></select>
    <button type="button" class="btn btn-primary" id="am-vrun">Run validation</button></div><div id="am-vout" style="margin-top:14px"></div>`;
  amEl("am-vrun").onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = "Running…"; const out = amEl("am-vout"); out.innerHTML = '<div class="muted">Simulating three modes, twice…</div>';
    try {
      const r = await api.amieValidate(amEl("am-vs").value, +amEl("am-vd").value), w = r.walk_forward, h = r.holdout, s = r.stress_double_spread;
      const line = (n, m) => `<div class="am-dec"><b>${n}</b> — ${amM(m)}</div>`;
      out.innerHTML = `<p><b>${amEsc(r.reliability)}</b></p><h3>Walk-forward (unseen windows)</h3>
        ${line("Adaptive (chooses a mode)", w.adaptive)}${line("Always scalping", w.fixed_scalp)}${line("Always day trading", w.fixed_day)}${line("Always swing", w.fixed_swing)}${line("No trading", w.no_trade)}
        <div class="muted">Window choices: ${r.windows.map((x) => `#${x.window} ${amEsc(x.chose)}`).join(" · ")}</div>
        <h3>Hold-out (final 20%, never used for choosing)</h3><div class="muted">Mode chosen from earlier data: ${amEsc(h.chosen_from_development)}</div>${line("Adaptive", h.adaptive)}${Object.entries(h.fixed).map(([k, v]) => line("Always " + k, v)).join("")}
        <h3>Stress: double the spread</h3>${line("Adaptive (walk-forward)", s.walk_forward.adaptive)}${line("Adaptive (hold-out)", s.holdout.adaptive)}
        <h3>By market regime at entry</h3>${Object.entries(r.by_regime).map(([k, v]) => `<div class="am-dec"><b>${amEsc(k)}</b> ${Object.entries(v).map(([m, x]) => `<div class="muted">${amEsc(m)}: ${amM(x)}</div>`).join("")}</div>`).join("") || '<div class="muted">none</div>'}
        <p class="muted">${amEsc(r.calibration_note)} ${amEsc(r.disclaimer)}</p>`;
    } catch (er) { out.innerHTML = `<div class="muted">${amEsc(er.message)}</div>`; }
    e.target.disabled = false; e.target.textContent = "Run validation";
  };
}

async function amAudit() {
  const box = amEl("am-audit");
  try {
    const r = await api.amieOverrides();
    box.innerHTML = `<h2 style="margin-top:0">Every manual action, on the record</h2><p class="muted">Who did what, when, from which state, and why. The system itself is recorded as “system” (for example when repeated errors pause the account).</p>
      ${r.overrides.map((o) => `<div class="am-dec"><b>${amEsc(o.action)}</b> by ${amEsc(o.actor)} · ${amEsc((o.ts || "").replace("T", " ").replace("Z", ""))}<div class="muted">${amEsc(o.target || "")} ${amEsc(o.prior_state || "")} → ${amEsc(o.new_state || "")} · ${amEsc(o.reason || "")}</div></div>`).join("") || '<div class="muted">No actions yet.</div>'}`;
  } catch (e) { box.innerHTML = `<div class="muted">Could not load: ${amEsc(e.message)}</div>`; }
}
function amEl(id) { return document.getElementById(id); }
