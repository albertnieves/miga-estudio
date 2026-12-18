const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setup, example, mockStripe, stripeEvent } = require("./test/shop");
const sku = "M02-MAN";
const control = { action: "configure", tracked: true, minimum: 1, target: 5 };
async function track(call, quantity, code = sku) {
  await call("inventory", { sku: code, revision: 1, ...control });
  if (quantity)
    await call("inventory", {
      sku: code,
      revision: 2,
      action: "count",
      quantity,
      reason: "Inicial",
    });
}
async function stock(call, code = sku) {
  return (await call("inventory")).find((row) => row.sku === code);
}
function lastPiece() {
  return {
    ...example(),
    items: [{ piece: 2, fabric: 0, quantity: 1 }],
    expectedTotal: 154900,
  };
}
test("Datos de compras e historial privados y recepciones parciales sin duplicar saldos", async (t) => {
  const { call, login } = await setup(t);
  await call("inventory", undefined, 401);
  await call("inventory/" + sku, undefined, 401);
  await call("inventory", control, 401);
  await login();
  assert.equal(new Set((await call("inventory")).map((r) => r.sku)).size, 25);
  assert.deepEqual(await call("availability"), []);
  await call("inventory", { sku, revision: 1, ...control, target: 1 }, 400);
  await track(call, 1);
  assert.equal((await stock(call)).suggested, 4);
  const buy = {
    sku,
    revision: 3,
    action: "buy",
    quantity: 4,
    unitCost: 12345,
    supplier: "Taller privado",
    expected: "2028-02-29",
  };
  for (const change of [
    { unitCost: 0 },
    { unitCost: 0.3 },
    { quantity: 0 },
    { quantity: 0.5 },
    { supplier: "" },
    { expected: "2029-02-29" },
  ])
    await call("inventory", { ...buy, ...change }, 400);
  await call("inventory", buy);
  await call("inventory", buy, 409);
  const row = await stock(call);
  assert.equal(row.suggested, 0);
  assert.equal(row.available, 1);
  assert.equal(row.incoming, 4);
  assert.equal(row.incomingCost, 49380);
  assert.deepEqual(await call("availability"), [{ sku, available: 1 }]);
  const receive = {
    sku,
    revision: 4,
    id: row.supplies[0].id,
    action: "receive",
    quantity: 1,
  };
  await call("inventory", { ...receive, quantity: 5 }, 409);
  await call("inventory", receive);
  await call("inventory", receive, 409);
  assert.equal((await stock(call)).incoming, 3);
  assert.equal((await stock(call)).incomingCost, 37035);
  await call("inventory", { ...receive, action: "cancel", revision: 5 });
  await call("inventory", { ...receive, revision: 6 }, 409);
  const final = await stock(call);
  assert.equal(final.available, 2);
  assert.equal(final.incoming, 0);
  assert.equal(final.incomingCost, 0);
  const log = await call("inventory/" + sku);
  assert.equal(log.length, 5);
  assert.equal(log[1].delta, 1);
  assert.match(log[0].reason, /Cancelación/);
});
test("Un carrito sin existencias revierte todas las reservas y el pedido", async (t) => {
  const { call, login } = await setup(t);
  await login();
  await track(call, 2);
  await track(call, 0, "M01-ROS");
  await call("checkout", example(), 409);
  assert.equal((await stock(call)).available, 2);
  assert.equal((await call("inventory/" + sku)).length, 2);
  assert.deepEqual(await call("orders"), []);
});
test("La última unidad solo se reserva una vez, incluso con compras simultáneas y reintentos", async (t) => {
  const { call, login } = await setup(t);
  await login();
  await track(call, 1);
  const inputs = [lastPiece(), lastPiece()];
  const results = await Promise.all(
    inputs.map((data) => call("checkout", data, [200, 409])),
  );
  assert.equal(results.filter((r) => r.order).length, 1);
  const index = results.findIndex((r) => r.order);
  const input = inputs[index];
  assert.equal(
    (await call("checkout", input)).order.id,
    results[index].order.id,
  );
  assert.equal((await stock(call)).available, 0);
  await call(
    "inventory",
    { sku, revision: 4, action: "count", quantity: 0, reason: "Prueba" },
    409,
  );
  await call(
    "inventory",
    { sku, revision: 4, ...control, tracked: false },
    409,
  );
  await call("order/simulate", { key: input.key, result: "declined" });
  assert.equal((await stock(call)).reserved, 1);
  await call("order/cancel", { key: input.key });
  assert.equal((await stock(call)).available, 1);
  await call("checkout", inputs[1 - index]);
  assert.equal((await stock(call)).reserved, 1);
});
for (const method of ["pickup", "shipping"]) {
  test(
    "Salida física única y reembolso tras la entrega · " + method,
    async (t) => {
      const { call, login } = await setup(t);
      await login();
      await track(call, 3);
      const input = example();
      if (method === "pickup")
        Object.assign(input, { method, expectedTotal: 387000 });
      const { order } = await call("checkout", input);
      await call("order/simulate", { key: input.key, result: "paid" });
      const path = "orders/" + order.id;
      for (const revision of [2, 3, 4]) {
        const current = await call(path, { action: "advance", revision });
        const shipped = ["sent", "delivered"].includes(current.delivery);
        const row = await stock(call);
        assert.equal(row.reserved, shipped ? 0 : 2);
        assert.equal(row.physical, shipped ? 1 : 3);
        assert.equal(row.available, 1);
      }
      await call(path, { action: "refund", revision: 5 });
      assert.equal((await stock(call)).physical, 1);
      assert.equal(
        (await call("inventory/" + sku)).filter((e) => e.delta < 0).length,
        1,
      );
    },
  );
}
test("El reembolso anterior a la salida devuelve la reserva sin incrementar el stock físico", async (t) => {
  const { call, login } = await setup(t);
  await login();
  await track(call, 3);
  const input = example();
  const { order } = await call("checkout", input);
  await call("order/simulate", { key: input.key, result: "paid" });
  await call("orders/" + order.id, { action: "refund", revision: 2 });
  const row = await stock(call);
  assert.equal(row.physical, 3);
  assert.equal(row.available, 3);
});
test("Las reservas sobreviven al reinicio y las abandonadas caducan en el simulador", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stock-"));
  const file = join(dir, "test.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const first = await setup(t, undefined, file);
  await first.login();
  await track(first.call, 2);
  const input = example();
  const { order } = await first.call("checkout", input);
  assert.equal(
    Date.parse(order.holdUntil) - Date.parse(order.created),
    1800000,
  );
  await first.close();
  const next = await setup(t, undefined, file);
  await next.login();
  assert.equal((await stock(next.call)).reserved, 2);
  const db = new DatabaseSync(file);
  db.prepare("UPDATE orders SET created=? WHERE id=?").run(
    new Date(Date.now() - 1801000).toISOString(),
    order.id,
  );
  db.close();
  assert.equal((await stock(next.call)).available, 2);
  await next.call("order/simulate", { key: input.key, result: "paid" }, 409);
  assert.equal(
    (await next.call("order", { key: input.key })).order.payment,
    "expired",
  );
  assert.equal((await next.call("inventory/" + sku)).length, 4);
});
test("Stripe libera la reserva solo ante el evento de caducidad firmado y una sola vez", async (t) => {
  const { config, session } = mockStripe();
  const { call, login, hook } = await setup(t, config);
  await login();
  await track(call, 2);
  const { order } = await call("checkout", example());
  assert.equal(order.holdUntil, undefined);
  const expired = stripeEvent("checkout.session.expired", {
    ...session,
    status: "expired",
  });
  assert.equal(await hook(expired, false), 400);
  assert.equal((await stock(call)).available, 0);
  assert.equal(await hook(expired), 200);
  assert.equal(await hook(expired), 200);
  assert.equal((await stock(call)).available, 2);
  assert.equal((await call("inventory/" + sku)).length, 4);
});
test("Un esquema posterior se rechaza antes de escribir en la base", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stock-"));
  const file = join(dir, "test.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(file);
  db.exec("PRAGMA user_version=2");
  const { createApp } = require("./server");
  assert.throws(
    () => createApp({ database: file, password: "clave-local-de-pruebas" }),
    /versión más reciente/,
  );
  assert.deepEqual(db.prepare("SELECT name FROM sqlite_master").all(), []);
  db.close();
});
