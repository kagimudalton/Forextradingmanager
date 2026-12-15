/* signup.js — public signup + Pesapal payment flow.
   Payment is never trusted from the browser redirect: after Pesapal sends the
   user back here, we only ask the backend to verify it server-side. */

let PLANS = {};          // { monthly: 50000, yearly: 500000 }
let CURRENCY = "";

const money = (n) => `${CURRENCY} ${Number(n).toLocaleString()}`.trim();

/* ---------- step display ---------- */
const STAGE = { "step-form": 1, "step-redirecting": 3, "step-confirming": 3, "step-success": 4, "step-error": 1 };

function showStep(id) {
  document.querySelectorAll(".su-step").forEach((el) => el.classList.toggle("active", el.id === id));
  const card = document.getElementById("su-card");
  const stage = STAGE[id] || 1;
  card.dataset.stage = String(stage);
  card.querySelectorAll(".su-steps li").forEach((li) => li.classList.toggle("current", Number(li.dataset.n) === Math.min(stage, 3)));
  card.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

function showFailure(msg) {
  document.getElementById("error-detail").textContent = msg;
  showStep("step-error");
}

/* ---------- prices, plan picker, total ---------- */
function renderPrices() {
  const m = PLANS.monthly, y = PLANS.yearly;
  if (m != null) document.getElementById("price-monthly").textContent = money(m);
  if (y != null) document.getElementById("price-yearly").textContent = money(y);

  // Real saving, computed from the actual prices (never hard-coded).
  if (m && y) {
    const pct = Math.round((1 - y / (m * 12)) * 100);
    if (pct > 0) {
      const badge = document.getElementById("yearly-badge");
      badge.textContent = `Save ${pct}%`;
      badge.hidden = false;
      document.getElementById("yearly-note").textContent = `≈ ${money(Math.round(y / 12))} / month`;
    }
  }
  updateTotal();
}

function updateTotal() {
  const plan = document.getElementById("su-plan").value;
  const el = document.getElementById("su-total");
  el.textContent = PLANS[plan] != null ? money(PLANS[plan]) : "—";
}

async function loadPlanPrices() {
  try {
    const { currency, plans, email_notifications } = await api.getPlans();
    const note = document.getElementById("su-notify-note");
    if (note && email_notifications) note.textContent = " We'll also email you the moment it's approved.";
    CURRENCY = currency || "";
    PLANS = plans || {};
    renderPrices();
  } catch (_) {
    ["monthly", "yearly"].forEach((k) => { document.getElementById(`price-${k}`).textContent = "—"; });
  }
}

function wirePlanPicker() {
  const opts = document.querySelectorAll(".su-plan");
  opts.forEach((btn) => btn.addEventListener("click", () => {
    opts.forEach((o) => { o.classList.remove("selected"); o.setAttribute("aria-checked", "false"); });
    btn.classList.add("selected");
    btn.setAttribute("aria-checked", "true");
    document.getElementById("su-plan").value = btn.dataset.plan;
    updateTotal();
  }));
}

/* ---------- password helpers ---------- */
function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 14) s++;
  return pw ? Math.max(1, s) : 0;
}

function wirePassword() {
  const input = document.getElementById("su-password");
  const meter = document.getElementById("su-meter");
  const eye = document.getElementById("su-eye");
  input.addEventListener("input", () => { meter.dataset.s = String(strength(input.value)); });
  eye.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    eye.dataset.on = show ? "1" : "0";
    eye.setAttribute("aria-label", show ? "Hide password" : "Show password");
  });
}

/* ---------- form ---------- */
function wireForm() {
  const form = document.getElementById("signup-form");
  const errorBox = document.getElementById("signup-error");
  const btn = document.getElementById("signup-btn");
  const label = btn.querySelector("span");

  const fail = (msg, input) => {
    errorBox.textContent = msg;
    errorBox.hidden = false;
    if (input) { input.classList.add("bad"); input.focus(); }
  };
  form.querySelectorAll("input").forEach((i) => i.addEventListener("input", () => i.classList.remove("bad")));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorBox.hidden = true;

    const email = document.getElementById("su-email");
    const username = document.getElementById("su-username");
    const password = document.getElementById("su-password");
    const phone = document.getElementById("su-phone");

    if (!/^\S+@\S+\.\S+$/.test(email.value.trim())) return fail("Please enter a valid email address.", email);
    if (username.value.trim().length < 3) return fail("Username must be at least 3 characters.", username);
    if (password.value.length < 8) return fail("Password must be at least 8 characters.", password);

    btn.disabled = true;
    label.textContent = "Please wait…";
    const payload = {
      email: email.value.trim(),
      username: username.value.trim(),
      password: password.value,
      plan: document.getElementById("su-plan").value,
    };
    if (phone.value.trim()) payload.phone_number = phone.value.trim();

    try {
      const result = await api.signupInitiate(payload);
      if (!result || !result.payment_link) throw new Error("No payment link returned");
      showStep("step-redirecting");
      setTimeout(() => { window.location.href = result.payment_link; }, 700);
    } catch (err) {
      fail(err.message || "Could not start signup");
      btn.disabled = false;
      label.textContent = "Continue to secure payment";
    }
  });
}

/* ---------- return from Pesapal ---------- */
async function confirmPayment(txRef, orderTrackingId) {
  showStep("step-confirming");
  try {
    const r = await api.signupConfirm({ tx_ref: txRef, order_tracking_id: orderTrackingId });
    if (r.status === "paid" || r.status === "approved") showStep("step-success");
    else showFailure("Payment status: " + r.status);
  } catch (err) {
    showFailure(err.message || "We could not verify your payment.");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(location.search);
  if (params.get("step") === "callback") {
    const trackingId = params.get("OrderTrackingId");
    const txRef = params.get("OrderMerchantReference");
    if (trackingId && txRef) { confirmPayment(txRef, trackingId); return; }
    showFailure("Missing payment details in the return link.");
    return;
  }
  showStep("step-form");
  loadPlanPrices();
  wirePlanPicker();
  wirePassword();
  wireForm();
});
