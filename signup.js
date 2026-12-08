/* signup.js — public signup + Pesapal payment flow.
   Payment is never trusted from the browser redirect: after Pesapal sends the
   user back here, we only ask the backend to verify it server-side. */

function showStep(id) {
  document.querySelectorAll(".signup-step").forEach((el) => el.classList.toggle("active", el.id === id));
}

function showFailure(msg) {
  document.getElementById("error-detail").textContent = msg;
  showStep("step-error");
}

async function loadPlanPrices() {
  try {
    const { currency, plans } = await api.getPlans();
    for (const key of Object.keys(plans)) {
      const el = document.getElementById(`price-${key}`);
      if (el) el.textContent = `${currency} ${Number(plans[key]).toLocaleString()}`;
    }
  } catch (_) {
    ["monthly", "yearly"].forEach((k) => {
      const el = document.getElementById(`price-${k}`);
      if (el) el.textContent = "—";
    });
  }
}

function wirePlanPicker() {
  const opts = document.querySelectorAll(".plan-option");
  opts.forEach((btn) => btn.addEventListener("click", () => {
    opts.forEach((o) => o.classList.remove("selected"));
    btn.classList.add("selected");
    document.getElementById("su-plan").value = btn.dataset.plan;
  }));
}

function wireForm() {
  const form = document.getElementById("signup-form");
  const errorBox = document.getElementById("signup-error");
  const btn = document.getElementById("signup-btn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    btn.disabled = true;
    btn.textContent = "Please wait…";
    const phone = document.getElementById("su-phone").value.trim();
    const payload = {
      email: document.getElementById("su-email").value.trim(),
      username: document.getElementById("su-username").value.trim(),
      password: document.getElementById("su-password").value,
      plan: document.getElementById("su-plan").value,
    };
    if (phone) payload.phone_number = phone;

    try {
      const result = await api.signupInitiate(payload);
      if (!result || !result.payment_link) throw new Error("No payment link returned");
      showStep("step-redirecting");
      setTimeout(() => { window.location.href = result.payment_link; }, 600);
    } catch (err) {
      errorBox.textContent = err.message || "Could not start signup";
      errorBox.hidden = false;
      btn.disabled = false;
      btn.textContent = "Continue to payment";
    }
  });
}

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
  loadPlanPrices();
  wirePlanPicker();
  wireForm();
});
