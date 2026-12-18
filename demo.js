// Demostración local desechable. Se usa la misma API que en el navegador.
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const { createApp } = require("./server");
const { pieces, sku } = require("./catalog");
const key = () => randomBytes(32).toString("hex");
async function demo() {
  const password = key();
  const app = createApp({ database: ":memory:", password });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const url = "http://127.0.0.1:" + app.address().port;
  let cookie = "";
  async function post(path, data) {
    const res = await fetch(url + "/api/" + path, {
      method: "POST",
      headers: { "X-Miga": "1", "Content-Type": "application/json", cookie },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error((await res.json()).error);
    if (path === "login") cookie = res.headers.get("set-cookie").split(";")[0];
    return res.json();
  }
  try {
    await post("login", { password });
    for (const [piece, fabric, physical, quantity, supplier, days] of [
      [2, 0, 3, 2],
      [4, 2, 2, 0, "Taller Oliva", -2],
      [5, 1, 1, 0],
      [1, 3, 5, 0, "Textil Sur", 4],
      [3, 0, 4, 1],
      [4, 4, 7, 0],
      [5, 3, 0, 0, "Taller Oliva", 8],
      [2, 1, 6, 0],
      [3, 4, 8, 2],
    ]) {
      const code = sku(piece, fabric);
      let revision = 1;
      const save = (data) =>
        post("inventory", { sku: code, revision: revision++, ...data });
      await save({ action: "configure", tracked: true, minimum: 2, target: 7 });
      if (physical)
        await save({
          action: "count",
          quantity: physical,
          reason: "Inventario inicial",
        });
      if (supplier)
        await save({
          action: "buy",
          quantity: 7 - physical,
          unitCost: pieces.find((p) => p.id === piece).price * 40,
          supplier,
          expected: new Date(Date.now() + days * 86400000)
            .toISOString()
            .slice(0, 10),
        });
      if (quantity) {
        const access = key();
        await post("checkout", {
          key: access,
          items: [{ piece, fabric, quantity }],
          expectedTotal:
            pieces.find((p) => p.id === piece).price * 100 * quantity,
          method: "pickup",
          name: "Cliente de ejemplo " + piece,
          email: "demo" + piece + "@example.test",
          phone: "600000000",
          consent: true,
        });
        await post("order/simulate", { key: access, result: "paid" });
      }
    }
    await post("logout", {});
    return { app, url, password };
  } catch (error) {
    app.close();
    throw error;
  }
}
if (require.main === module)
  demo().then(({ url, password }) => {
    console.log("MIGA · Demo en memoria. Al cerrar se pierden los cambios.");
    console.log(url + "/crm · Abre Almacén");
    console.log("Clave temporal", password);
  });
module.exports = { demo };
