const test = require("node:test");
const assert = require("node:assert/strict");
const { paymentConfig } = require("./orders");
const { setup, example, key, mockStripe, stripeEvent } = require("./test/shop");
test("Configuración cerrada ante claves reales, incompletas o un host no local", () => {
  const local = (env) => paymentConfig(env, "127.0.0.1", 3000);
  assert.equal(local({}).mode, "demo");
  assert.equal(local({ NODE_ENV: "production" }).mode, "off");
  assert.throws(() => local({ MIGA_PAYMENTS: "stripe" }));
  assert.throws(() =>
    local({
      STRIPE_SECRET_KEY: "sk_live_example",
      STRIPE_WEBHOOK_SECRET: "whsec_example",
    }),
  );
  assert.throws(() =>
    paymentConfig({ MIGA_PAYMENTS: "demo" }, "0.0.0.0", 3000),
  );
  assert.throws(() =>
    local({ MIGA_PAYMENTS: "demo", STRIPE_SECRET_KEY: "sk_test_example" }),
  );
});
test("El servidor calcula el total, comprueba los datos y protege la dirección", async (t) => {
  const { call, login } = await setup(t);
  const input = example();
  for (const change of [
    { consent: false },
    { method: "other" },
    { zip: "07001" },
    { street: " " },
    { items: [] },
    { items: [{ piece: 2, fabric: 99, quantity: 1 }] },
    { items: [{ piece: 1, fabric: 0, quantity: 1.2 }] },
    { items: [{ piece: 1, fabric: 1, quantity: 11 }] },
    { items: [input.items[0], input.items[0]] },
  ]) {
    await call("checkout", { ...input, ...change }, 400);
  }
  await call("checkout", { ...input, expectedTotal: 1 }, 409);
  const data = await call("checkout", {
    ...input,
    shipping: 0,
    total: 1,
    payment: "paid",
    items: input.items.map((i) => ({ ...i, unit: 1 })),
  });
  assert.equal(data.order.payment, "pending");
  assert.equal(data.order.total, 392900);
  assert.equal(data.order.shipping, 5900);
  assert.equal(data.order.vat, Math.round((392900 * 21) / 121));
  assert.equal(data.order.buyer, undefined);
  assert.equal(data.order.accessHash, undefined);
  assert.equal((await call("checkout", input)).order.id, data.order.id);
  await call("checkout", { ...input, street: "Otra dirección" }, 409);
  await call("order", { key: key() }, 404);
  await call("orders", undefined, 401);
  await call("orders/" + data.order.id, { action: "advance" }, 401);
  await login();
  const orders = await call("orders");
  assert.equal(orders.length, 1);
  assert.equal(orders[0].buyer.address.street, input.street);
  assert.equal(orders[0].accessHash, undefined);
});
test("La entrega exige pago y revisión vigente. La recogida y el reembolso siguen su secuencia", async (t) => {
  const { call, login } = await setup(t);
  const input = { ...example(), method: "pickup", expectedTotal: 387000 };
  const { order } = await call("checkout", input);
  await login();
  const path = "orders/" + order.id;
  await call(path, { action: "advance", revision: 1 }, 409);
  await call("order/simulate", { key: input.key, result: "paid" });
  await call(path, { action: "advance", revision: 1 }, 409);
  await call("order/cancel", { key: input.key }, 409);
  for (const [step, delivery] of [
    "preparing",
    "ready",
    "delivered",
  ].entries()) {
    const updated = await call(path, { action: "advance", revision: step + 2 });
    assert.equal(updated.delivery, delivery);
  }
  await call(path, { action: "advance", revision: 5 }, 409);
  const returned = await call(path, { action: "refund", revision: 5 });
  assert.equal(returned.refunded, order.total);
  await call(path, { action: "refund", revision: 6 }, 409);
});

test("Stripe Checkout, verificación de firma, eventos duplicados, importes y reembolso", async (t) => {
  const { config, calls, session } = mockStripe();
  const { call, hook, login } = await setup(t, config);
  const input = example();
  const { order, checkoutUrl } = await call("checkout", input);
  assert.equal(checkoutUrl, session.url);
  const { params, headers } = calls[0];
  assert.equal(params.get("line_items[0][price_data][unit_amount]"), "149000");
  assert.equal(params.get("line_items[0][quantity]"), "2");
  assert.equal(params.get("line_items[2][price_data][unit_amount]"), "5900");
  assert.equal(
    params.get("success_url"),
    "http://127.0.0.1:3000/compra#" + order.id,
  );
  assert.equal(headers.get("idempotency-key"), "miga-" + order.id);
  assert.equal((await call("checkout", input)).order.id, order.id);
  assert.equal(
    calls.filter((c) => c.path === "/v1/checkout/sessions").length,
    1,
  );
  await call("order/simulate", { key: input.key, result: "paid" }, 403);
  const paid = {
    ...session,
    status: "complete",
    payment_status: "paid",
    payment_intent: "pi_example",
  };
  const event = stripeEvent("checkout.session.completed", paid);
  assert.equal(await hook(event, false), 400);
  assert.equal(await hook({ ...event, livemode: true }), 400);
  for (const patch of [
    { amount_total: 1 },
    { currency: "usd" },
    { id: "cs_wrong" },
    { client_reference_id: "incorrect" },
  ]) {
    assert.equal(
      await hook({ ...event, data: { object: { ...paid, ...patch } } }),
      409,
    );
  }
  assert.equal(
    (await call("order", { key: input.key })).order.payment,
    "pending",
  );
  assert.equal(await hook(event), 200);
  assert.equal(await hook(event), 200);
  assert.equal(
    await hook(
      stripeEvent("checkout.session.expired", {
        ...session,
        status: "expired",
      }),
    ),
    200,
  );
  await login();
  const [record] = await call("orders");
  assert.equal(record.payment, "paid");
  assert.equal(record.history.length, 2);
  const refund = await call("orders/" + order.id, {
    action: "refund",
    revision: record.revision,
  });
  assert.equal(refund.payment, "refunded");
  assert.equal(calls.at(-1).params.get("payment_intent"), "pi_example");
  assert.equal(
    await hook(stripeEvent("checkout.session.completed", paid)),
    200,
  );
  assert.equal(
    (await call("order", { key: input.key })).order.payment,
    "refunded",
  );
});
test("El retorno comprueba el estado en Stripe y respeta devoluciones parciales externas", async (t) => {
  const { config, session } = mockStripe();
  const { call, hook } = await setup(t, config);
  const input = example();
  await call("checkout", input);
  Object.assign(session, {
    status: "complete",
    payment_status: "paid",
    payment_intent: "pi_test",
  });
  const lookup = async () => (await call("order", { key: input.key })).order;
  assert.equal((await lookup()).payment, "paid");
  for (const amount of [2000, 1000, 392900]) {
    assert.equal(
      await hook(
        stripeEvent("charge.refunded", {
          payment_intent: "pi_test",
          amount: 392900,
          currency: "eur",
          amount_refunded: amount,
        }),
      ),
      200,
    );
    assert.equal((await lookup()).refunded, Math.max(amount, 2000));
  }
  assert.equal((await lookup()).payment, "refunded");
});
test("Cancelar en Stripe expira primero la sesión y bloquea la simulación", async (t) => {
  const { config, calls } = mockStripe();
  const { call } = await setup(t, config);
  const input = example();
  await call("checkout", input);
  assert.equal(
    (await call("order/cancel", { key: input.key })).order.payment,
    "cancelled",
  );
  assert.match(calls.at(-1).path, /\/expire$/);
  await call("order/simulate", { key: input.key, result: "paid" }, 403);
});
test("Un fallo de conexión recupera la misma sesión de Stripe y conserva un solo pedido", async (t) => {
  const { config, calls, session } = mockStripe({ loseFirst: true });
  const { call, login } = await setup(t, config);
  const input = example();
  await call("checkout", input, 403, { origin: "http://localhost:3000" });
  assert.equal(calls.length, 0);
  await call("checkout", input, 502, { origin: config.origin });
  const result = await call("order", { key: input.key, optional: true });
  assert.equal(result.checkoutUrl, session.url);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].params.toString(), calls[1].params.toString());
  assert.equal(
    calls[0].headers.get("idempotency-key"),
    calls[1].headers.get("idempotency-key"),
  );
  await login();
  assert.equal((await call("orders")).length, 1);
});
test("Con pagos desactivados no se registran pedidos", async (t) => {
  const { call, login } = await setup(t, { mode: "off" });
  const data = example();
  assert.equal((await call("payments")).mode, "off");
  await call("checkout", data, 503);
  assert.deepEqual(await call("order", { key: data.key, optional: true }), {
    order: null,
  });
  await login();
  assert.deepEqual(await call("orders"), []);
});
test("Un reembolso pendiente bloquea el envío hasta que Stripe confirma o comunica el fallo", async (t) => {
  const { config, session } = mockStripe({ refundStatus: "pending" });
  const { call, login, hook } = await setup(t, config);
  const input = example();
  const { order } = await call("checkout", input);
  Object.assign(session, {
    status: "complete",
    payment_status: "paid",
    payment_intent: "pi_example",
  });
  await call("order", { key: input.key });
  await login();
  const path = "orders/" + order.id;
  const pending = await call(path, { action: "refund", revision: 2 });
  assert.equal(pending.payment, "refunding");
  const charge = {
    payment_intent: "pi_example",
    amount: 392900,
    currency: "eur",
  };
  assert.equal(
    await hook(
      stripeEvent("charge.refunded", {
        ...charge,
        amount_refunded: charge.amount,
      }),
    ),
    200,
  );
  assert.equal((await call("orders"))[0].payment, "refunding");
  await call(path, { action: "advance", revision: pending.revision }, 409);
  assert.equal(
    await hook(
      stripeEvent("refund.failed", {
        ...charge,
        id: "re_test",
        status: "failed",
      }),
    ),
    200,
  );
  const [record] = await call("orders");
  assert.equal(record.payment, "paid");
  assert.equal(record.refunded, 0);
  assert.equal(record.history[0].description, "Reembolso fallido");
});
