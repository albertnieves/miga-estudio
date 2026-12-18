const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { createApp } = require("./server");
const password = randomUUID();
const sample = {
  key: randomUUID(),
  consent: true,
  name: "Prueba",
  email: "TEST@example.test",
  phone: "+34 600 000 000",
  piece: 2,
  fabric: 0,
  message: "Consulta",
};
async function setup(t, database = ":memory:") {
  const app = createApp({ database, password, secure: true });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const close = () =>
    app.listening && new Promise((resolve) => app.close(resolve));
  t.after(close);
  const base = "http://127.0.0.1:" + app.address().port;
  let cookie = "";
  const call = (path, method = "GET", data) =>
    fetch(base + path, {
      method,
      headers: { cookie, "X-Miga": "1", "Content-Type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
    });
  async function login() {
    const response = await call("/api/login", "POST", { password });
    assert.equal(response.status, 200);
    const header = response.headers.get("set-cookie");
    for (const attr of ["HttpOnly", "SameSite=Strict", "Secure"])
      assert.ok(header.includes(attr));
    cookie = header.split(";")[0];
    return cookie;
  }
  const list = async () => (await call("/api/leads")).json();
  return { base, call, login, list, close };
}
test("Acceso privado, caducidad al salir y ficheros internos fuera de la web", async (t) => {
  const { base, call, login, list } = await setup(t);
  for (const path of [
    "/server.js",
    "/.miga/clave-local",
    "/.miga/miga.sqlite",
    "/.env",
    "/.git/config",
  ]) {
    assert.equal((await call(path)).status, 404);
  }
  for (const path of ["/", "/crm", "/store.js", "/catalog.js", "/crm.css"])
    assert.equal((await call(path)).status, 200);
  assert.equal((await call("/api/leads")).status, 401);
  assert.equal((await call("/api/leads/1", "DELETE", {})).status, 401);
  assert.equal(
    (await call("/api/login", "POST", { password: "incorrecta" })).status,
    401,
  );
  await login();
  assert.deepEqual(await list(), []);
  const cross = await fetch(base + "/api/requests", {
    method: "POST",
    body: JSON.stringify(sample),
  });
  assert.equal(cross.status, 403);
  await call("/api/logout", "POST", {});
  assert.equal((await call("/api/leads")).status, 401);
});
test("La tienda valida datos y consentimiento y no acepta importes ni estados del navegador", async (t) => {
  const { call, login, list } = await setup(t);
  const post = (overrides) =>
    call("/api/requests", "POST", { ...sample, ...overrides });
  for (const values of [
    { consent: false },
    { email: "error" },
    { phone: "hola" },
    { name: " " },
    { piece: 20 },
    { fabric: -1 },
    { piece: null, fabric: null, message: "" },
    { message: "a".repeat(1501) },
  ]) {
    assert.equal((await post(values)).status, 400);
  }
  assert.equal((await post({ message: "a".repeat(17000) })).status, 413);
  const response = await post({
    amount: 1,
    estimate: 1,
    stage: "Ganada",
    owner: "falso",
  });
  assert.deepEqual(await response.json(), { ok: true });
  await post({});
  await post({ key: randomUUID(), piece: null, fabric: null });
  await login();
  const rows = await list();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].estimate, null);
  assert.equal(rows[1].estimate, 149000);
  assert.equal(rows[1].email, "test@example.test");
  assert.equal(rows[1].stage, "Nueva");
  assert.equal(rows[1].amount, null);
  assert.equal(rows[1].owner, "");
  assert.equal(rows[1].requestKey, undefined);
});
test("Alta interna, historial, importes, conflictos entre editores y borrado en cascada", async (t) => {
  const { call, login, list } = await setup(t);
  await login();
  const lead = {
    ...sample,
    stage: "En contacto",
    amount: null,
    owner: "Equipo",
    followUp: "2027-01-03",
  };
  assert.equal((await call("/api/leads", "POST", lead)).status, 201);
  const [row] = await list();
  const path = "/api/leads/" + row.id;
  assert.equal(row.source, "Estudio");
  const patch = (changes) => call(path, "PATCH", { ...row, ...changes });
  for (const changes of [
    { followUp: "2027-02-29" },
    { amount: -4 },
    { stage: "Ganada" },
    { stage: "Falsa" },
  ]) {
    assert.equal((await patch(changes)).status, 400);
  }
  assert.equal(
    (
      await patch({
        stage: "Ganada",
        amount: 140050,
        note: "Presupuesto aceptado",
      })
    ).status,
    200,
  );
  assert.equal((await patch({ owner: "Otra persona" })).status, 409);
  assert.equal((await call(path, "DELETE", row)).status, 409);
  const [updated] = await list();
  assert.equal(updated.followUp, "");
  assert.equal(updated.revision, 2);
  const [history] = await (await call(path)).json();
  assert.equal(history.note, "Presupuesto aceptado");
  assert.match(history.description, /Ganada/);
  assert.equal((await call(path, "DELETE", updated)).status, 200);
  assert.deepEqual(await list(), []);
  assert.deepEqual(await (await call(path)).json(), []);
});
test("Límite de intentos de inicio de sesión", async (t) => {
  const { call } = await setup(t);
  for (let i = 0; i < 10; i++)
    assert.equal((await call("/api/login", "POST", {})).status, 401);
  assert.equal((await call("/api/login", "POST", {})).status, 429);
});

test("Un reintento solo confirma la misma solicitud", async (t) => {
  const { call, list, login } = await setup(t);
  const post = (values) =>
    call("/api/requests", "POST", { ...sample, ...values });
  assert.equal((await post({})).status, 201);
  assert.equal((await post({ message: "Otro mensaje" })).status, 409);
  assert.equal((await post({})).status, 200);
  assert.equal((await post({ email: "otro@example.test" })).status, 409);
  await login();
  const rows = await list();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].message, sample.message);
  const manual = {
    ...sample,
    key: randomUUID(),
    stage: "Nueva",
    amount: null,
    followUp: "",
  };
  assert.equal((await call("/api/leads", "POST", manual)).status, 201);
  assert.equal(
    (await call("/api/leads", "POST", { ...manual, amount: 1900 })).status,
    409,
  );
  assert.equal((await list()).length, 2);
});

test("Al reiniciar se conservan las fichas y caducan las sesiones", async (t) => {
  const { mkdtempSync, rmSync } = require("node:fs");
  const { tmpdir } = require("node:os");
  const { join } = require("node:path");
  const dir = mkdtempSync(join(tmpdir(), "miga-test-"));
  const file = join(dir, "test.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const first = await setup(t, file);
  const cookie = await first.login();
  await first.call("/api/requests", "POST", sample);
  await first.close();
  const second = await setup(t, file);
  const response = await fetch(second.base + "/api/leads", {
    headers: { cookie },
  });
  assert.equal(response.status, 401);
  await second.login();
  const [saved] = await second.list();
  assert.equal(saved.message, sample.message);
});
