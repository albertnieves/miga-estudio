const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const Stripe = require("stripe");
const { createApp } = require("../server");
const { paymentConfig } = require("../orders");
const key = () => randomBytes(32).toString("hex");
function example() {
  return {
    key: key(),
    name: "Ejemplo",
    email: "miga@example.test",
    phone: "600000000",
    consent: true,
    method: "shipping",
    street: "Calle Ficticia, 8",
    zip: "46001",
    city: "Valencia",
    items: [
      { piece: 2, fabric: 0, quantity: 2 },
      { piece: 1, fabric: 3, quantity: 1 },
    ],
    expectedTotal: 392900,
  };
}
async function setup(t, payments = { mode: "demo" }, database = ":memory:") {
  const password = key();
  const app = createApp({ database, password, payments });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const close = () =>
    app.listening ? new Promise((resolve) => app.close(resolve)) : undefined;
  t.after(close);
  const base = "http://127.0.0.1:" + app.address().port + "/api/";
  let cookie = "";
  async function call(path, body, status = 200, headers = {}) {
    const res = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        "X-Miga": "1",
        "Content-Type": "application/json",
        cookie,
        ...headers,
      },
      body: body && JSON.stringify(body),
    });
    const result = await res.json();
    if (Array.isArray(status))
      assert.ok(status.includes(res.status), JSON.stringify(result));
    else assert.equal(res.status, status, JSON.stringify(result));
    if (path === "login") cookie = res.headers.get("set-cookie").split(";")[0];
    return result;
  }
  async function hook(event, valid = true) {
    const payload = JSON.stringify(event);
    const signature = payments.stripe.webhooks.generateTestHeaderString({
      payload,
      secret: valid ? payments.secret : key(),
    });
    const res = await fetch(base + "stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": signature },
      body: payload,
    });
    return res.status;
  }
  return { call, close, hook, login: () => call("login", { password }) };
}
// El SDK real serializa la sesión y verifica firmas. Solo se sustituye el transporte HTTP.
function mockStripe({ loseFirst = false, refundStatus = "succeeded" } = {}) {
  const env = {
    STRIPE_SECRET_KEY: "sk_test_" + key(),
    STRIPE_WEBHOOK_SECRET: "whsec_" + key(),
  };
  const config = paymentConfig(env, "127.0.0.1", 3000);
  const calls = [];
  const session = {
    id: "cs_test_miga",
    mode: "payment",
    amount_total: 392900,
    currency: "eur",
    livemode: false,
    status: "open",
    payment_status: "unpaid",
    url: "https://checkout.stripe.com/c/pay/cs_test_miga",
  };
  const httpClient = Stripe.createFetchHttpClient(async (url, init) => {
    const params = new URLSearchParams(init.body);
    const path = new URL(url).pathname;
    calls.push({ path, params, headers: new Headers(init.headers) });
    if (path === "/v1/checkout/sessions") {
      session.metadata = { miga_order: params.get("metadata[miga_order]") };
      session.client_reference_id = params.get("client_reference_id");
      if (loseFirst && calls.length === 1)
        throw new Error("Conexión interrumpida");
    }
    if (path.endsWith("/expire")) session.status = "expired";
    if (path === "/v1/refunds")
      return Response.json({
        id: "re_test",
        status: refundStatus,
        payment_intent: "pi_example",
        amount: 392900,
        currency: "eur",
      });
    return Response.json(session);
  });
  config.stripe = new Stripe(env.STRIPE_SECRET_KEY, {
    httpClient,
    maxNetworkRetries: 0,
  });
  return { config, calls, session };
}
const stripeEvent = (type, object) => ({
  id: "evt_" + key(),
  object: "event",
  type,
  livemode: false,
  data: { object },
});

module.exports = { setup, example, key, mockStripe, stripeEvent };
