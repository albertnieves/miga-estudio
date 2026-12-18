const { check, field, contact } = require("./validation");
const { createOrders, paymentConfig } = require("./orders");
const { createServer } = require("node:http");
const { DatabaseSync } = require("node:sqlite");
const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { pieces, fabrics, stages } = require("./catalog");

const types = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css",
  webp: "image/webp",
  ttf: "font/ttf",
  svg: "image/svg+xml",
};
const assets = new Set([
  "index.html",
  "compra.html",
  "compra.css",
  "compra.js",
  "cart.js",
  "crm-orders.js",
  "crm-inventory.js",
  "inventory.css",
  "store.css",
  "store.js",
  "catalog.js",
  "miga.svg",
  "crm.html",
  "crm.css",
  "crm.js",
  "font.ttf",
  "casa.webp",
  ...pieces.map((p) => p.id + ".webp"),
]);
const sessionLifetime = 8 * 60 * 60 * 1000;
const token = () => randomBytes(32).toString("hex");
const digest = (value) => createHash("sha256").update(value).digest();
function deal(data) {
  const { stage, amount, followUp } = data;
  check(stages.includes(stage));
  check(
    amount === null ||
      (Number.isSafeInteger(amount) && amount >= 0 && amount <= 99999999),
    "Importe no válido.",
  );
  check(
    !["Presupuestada", "Ganada"].includes(stage) || amount > 0,
    "Indica el importe del presupuesto.",
  );
  check(
    followUp === "" ||
      (typeof followUp === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(followUp) &&
        Number.isFinite(Date.parse(followUp)) &&
        new Date(followUp).toISOString().startsWith(followUp)),
    "Fecha no válida.",
  );
  return [
    stage,
    amount,
    stages.indexOf(stage) >= 3 ? "" : followUp,
    field(data.owner, 60),
  ];
}
async function body(req) {
  check(
    req.headers["content-type"]?.split(";")[0] === "application/json" &&
      req.headers["x-miga"] === "1",
    "Solicitud no permitida.",
    403,
  );
  const raw = await rawBody(req, 16384);
  let data;
  try {
    data = JSON.parse(raw.toString());
  } catch {
    check(false);
  }
  check(data && typeof data === "object" && !Array.isArray(data));
  return data;
}
async function rawBody(req, maxSize) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= maxSize, "Solicitud demasiado larga.", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function createApp({
  database,
  password,
  secure = false,
  payments = { mode: secure ? "off" : "demo" },
}) {
  check(
    typeof password === "string" && password.length >= 16,
    "Usa al menos 16 caracteres en MIGA_PASSWORD.",
  );
  const db = new DatabaseSync(database);
  if (db.prepare("PRAGMA user_version").get().user_version > 1) {
    db.close();
    throw new Error("La base requiere una versión más reciente de MIGA.");
  }
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT, requestKey TEXT UNIQUE NOT NULL, created TEXT NOT NULL,
      source TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL,
      piece INTEGER, fabric INTEGER, estimate INTEGER, message TEXT NOT NULL, consentAt TEXT,
      stage TEXT NOT NULL, amount INTEGER, followUp TEXT NOT NULL, owner TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY, lead INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      created TEXT NOT NULL, description TEXT NOT NULL, note TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS lead_history ON events(lead,id);
  `);
  const sessions = new Map(),
    limits = new Map();
  const cleanup = setInterval(() => {
    for (const [id, expires] of sessions)
      if (expires <= Date.now()) sessions.delete(id);
    for (const [key, entry] of limits)
      if (entry.reset <= Date.now()) limits.delete(key);
  }, 60000).unref();
  function limit(key, maximum) {
    let entry = limits.get(key);
    if (!entry || entry.reset <= Date.now()) {
      entry = { count: 0, reset: Date.now() + 600000 };
      limits.set(key, entry);
    }
    check(
      ++entry.count <= maximum,
      "Demasiados intentos. Espera diez minutos.",
      429,
    );
  }
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  const orders = createOrders(db, transaction, payments);
  const cookie = (value, seconds) =>
    `miga_session=${value}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${seconds}${secure ? "; Secure" : ""}`;
  const server = createServer(async (req, res) => {
    const json = (status, value) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify(value));
    };
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    try {
      const path = req.url.split("?")[0];
      const method = req.method;
      if (!path.startsWith("/api/")) {
        const file =
          path === "/"
            ? "index.html"
            : path === "/compra"
              ? "compra.html"
              : ["/crm", "/crm/"].includes(path)
                ? "crm.html"
                : path.slice(1);
        check(
          assets.has(file) && ["GET", "HEAD"].includes(method),
          "Página no encontrada.",
          404,
        );
        const content = readFileSync(join(__dirname, file));
        res.setHeader("Content-Type", types[file.split(".").pop()]);
        if (!file.endsWith(".html"))
          res.setHeader("Cache-Control", "public, max-age=300");
        return res.end(content);
      }
      const id = req.headers.cookie?.match(
        /(?:^|; *)miga_session=([a-f0-9]{64})(?:;|$)/,
      )?.[1];
      const ip = req.socket.remoteAddress;
      if (path === "/api/stripe/webhook" && method === "POST") {
        await orders.webhook(
          await rawBody(req, 512 * 1024),
          req.headers["stripe-signature"],
        );
        return json(200, { received: true });
      }
      if (path === "/api/payments" && method === "GET")
        return json(200, { mode: payments.mode });
      const data = method === "GET" ? null : await body(req);
      if (path === "/api/availability" && method === "GET") {
        orders.expire();
        return json(200, orders.inventory.availability());
      }
      if (
        method === "POST" &&
        [
          "/api/checkout",
          "/api/order",
          "/api/order/simulate",
          "/api/order/cancel",
        ].includes(path)
      ) {
        const creating = path === "/api/checkout";
        if (payments.mode === "stripe" && req.headers.origin) {
          check(
            req.headers.origin === payments.origin,
            "Abre la tienda en " +
              payments.origin +
              " para poder volver al pedido desde Stripe.",
            403,
          );
        }
        limit((creating ? "checkout" : "order") + ip, creating ? 30 : 150);
        orders.expire();
        return json(200, await orders.guest(path, data));
      }
      const now = new Date().toISOString();
      if (path === "/api/login" && method === "POST") {
        limit("login" + ip, 10);
        check(
          typeof data.password === "string" &&
            timingSafeEqual(digest(data.password), digest(password)),
          "Clave incorrecta.",
          401,
        );
        limits.delete("login" + ip);
        sessions.delete(id);
        const session = token();
        sessions.set(session, Date.now() + sessionLifetime);
        res.setHeader("Set-Cookie", cookie(session, sessionLifetime / 1000));
        return json(200, { ok: true });
      }
      if (path === "/api/logout" && method === "POST") {
        sessions.delete(id);
        res.setHeader("Set-Cookie", cookie("", 0));
        return json(200, { ok: true });
      }
      const site = path === "/api/requests" && method === "POST";
      if (!site) {
        const remaining = sessions.get(id) - Date.now();
        check(remaining > 0, "Inicia sesión para continuar.", 401);
        res.setHeader("X-Session-Remaining-Ms", remaining);
      }
      if (path.startsWith("/api/inventory") || path.startsWith("/api/orders"))
        orders.expire();
      if (path === "/api/inventory") {
        if (method === "GET") return json(200, orders.inventory.list());
        if (method === "POST") return json(200, orders.inventory.update(data));
      }
      const movements = path.match(/^\/api\/inventory\/([A-Z0-9-]+)$/);
      if (movements && method === "GET")
        return json(200, orders.inventory.history(movements[1]));
      if (path === "/api/orders" && method === "GET")
        return json(200, orders.list());
      const orderPath = path.match(/^\/api\/orders\/([0-9a-f]{16})$/);
      if (orderPath && method === "POST")
        return json(200, await orders.manage(orderPath[1], data));
      if (site || (path === "/api/leads" && method === "POST")) {
        if (site) {
          limit("form" + ip, 30);
          check(
            data.consent === true,
            "Acepta el uso de los datos para atender tu solicitud.",
          );
        }
        check(
          typeof data.key === "string" && /^[a-f0-9-]{32,64}$/.test(data.key),
        );
        const { piece, fabric } = data;
        const product = pieces.find((p) => p.id === piece);
        check(
          (piece === null && fabric === null) ||
            (product && Number.isInteger(fabric) && fabrics[fabric]),
        );
        const values = site ? [stages[0], null, "", ""] : deal(data);
        const message = field(data.message, 1500, site && !product);
        const [name, email, phone] = contact(data);
        const [stage, amount, followUp, owner] = values;
        const request = {
          source: site ? "Web" : "Estudio",
          name,
          email,
          phone,
          piece,
          fabric,
          message,
        };
        if (!site) Object.assign(request, { stage, amount, followUp, owner });
        const result = db
          .prepare(
            `INSERT INTO leads (requestKey,created,source,name,email,phone,piece,fabric,estimate,message,consentAt,stage,amount,followUp,owner)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(requestKey) DO NOTHING`,
          )
          .run(
            data.key,
            now,
            request.source,
            name,
            email,
            phone,
            piece,
            fabric,
            product ? product.price * 100 : null,
            message,
            site ? now : null,
            ...values,
          );
        if (!result.changes) {
          // Un reintento nunca debe sobrescribir la ficha ni confirmar cambios descartados.
          const previous = db
            .prepare("SELECT * FROM leads WHERE requestKey=?")
            .get(data.key);
          check(
            previous &&
              Object.entries(request).every(
                ([key, value]) => previous[key] === value,
              ),
            "Esta solicitud ya se registró con otros datos. Revisa la ficha o abre un formulario nuevo.",
            409,
          );
          return json(200, { ok: true });
        }
        return json(201, { ok: true });
      }
      if (path === "/api/leads" && method === "GET") {
        return json(
          200,
          db
            .prepare(
              `SELECT id,created,source,name,email,phone,piece,fabric,estimate,message,stage,amount,followUp,owner,revision FROM leads ORDER BY id DESC`,
            )
            .all(),
        );
      }
      const match = path.match(/^\/api\/leads\/(\d+)$/);
      check(match, "Ruta no encontrada.", 404);
      const lead = Number(match[1]);
      if (method === "GET")
        return json(
          200,
          db
            .prepare(
              "SELECT created,description,note FROM events WHERE lead=? ORDER BY id DESC",
            )
            .all(lead),
        );
      check(["PATCH", "DELETE"].includes(method), "Método no permitido.", 405);
      transaction(() => {
        const old = db.prepare("SELECT * FROM leads WHERE id=?").get(lead);
        check(
          old && data.revision === old.revision,
          "La ficha cambió. Vuelve a cargarla antes de guardar.",
          409,
        );
        if (method === "DELETE")
          return db.prepare("DELETE FROM leads WHERE id=?").run(lead);
        const details = contact(data);
        const values = deal(data);
        const changes = [];
        if (old.stage !== data.stage)
          changes.push(old.stage + " → " + data.stage);
        if (old.amount !== data.amount)
          changes.push(
            data.amount === null
              ? "Importe retirado"
              : (data.amount / 100).toLocaleString("es-ES") + " €",
          );
        if (old.followUp !== values[2])
          changes.push(
            values[2] ? "Seguimiento " + values[2] : "Seguimiento cerrado",
          );
        if (old.owner !== values[3]) changes.push(values[3] || "Sin asignar");
        if (
          [old.name, old.email, old.phone].some(
            (value, i) => details[i] !== value,
          )
        )
          changes.push("Contacto actualizado");
        const note = field(data.note, 1500);
        if (!note && !changes.length) return;
        db.prepare(
          "UPDATE leads SET name=?,email=?,phone=?,stage=?,amount=?,followUp=?,owner=?,revision=revision+1 WHERE id=?",
        ).run(...details, ...values, lead);
        db.prepare(
          "INSERT INTO events(lead,created,description,note) VALUES(?,?,?,?)",
        ).run(lead, now, changes.join(" · ") || "Nota", note);
      });
      json(200, { ok: true });
    } catch (error) {
      json(error.status || 500, {
        error: error.status
          ? error.message
          : "No se pudo completar la operación. Inténtalo de nuevo.",
      });
    }
  });
  server.on("close", () => {
    clearInterval(cleanup);
    db.close();
  });
  return server;
}
module.exports = { createApp };
if (require.main === module) {
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.PORT || 3000);
  const dir = process.env.MIGA_DATA || join(__dirname, ".miga");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let password = process.env.MIGA_PASSWORD;
  if (
    !password &&
    host === "127.0.0.1" &&
    process.env.NODE_ENV !== "production"
  ) {
    const file = join(dir, "clave-local");
    try {
      writeFileSync(file, token(), { flag: "wx", mode: 0o600 });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    password = readFileSync(file, "utf8");
    console.log("Clave de desarrollo para /crm en", file);
  }
  createApp({
    database: join(dir, "miga.sqlite"),
    password,
    secure: process.env.NODE_ENV === "production",
    payments: paymentConfig(process.env, host, port),
  }).listen(port, host, () => console.log(`Miga en http://${host}:${port}`));
}
