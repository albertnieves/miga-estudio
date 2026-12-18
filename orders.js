const { createInventory } = require("./inventory");
const { createHash, randomBytes } = require("node:crypto");
const Stripe = require("stripe");
const {
  pieces,
  fabrics,
  deliveryFee,
  vatRate,
  maxUnits,
  nextStep,
  deliveryLabels,
  paymentLabels,
} = require("./catalog");
const { check, field, contact } = require("./validation");

function paymentConfig(env, host, port) {
  const local =
    ["127.0.0.1", "localhost"].includes(host) && env.NODE_ENV !== "production";
  const { STRIPE_SECRET_KEY: key, STRIPE_WEBHOOK_SECRET: secret } = env;
  const mode =
    env.MIGA_PAYMENTS || (key || secret ? "stripe" : local ? "demo" : "off");
  if (mode === "off") return { mode };
  check(local, "Esta versión de portfolio solo permite probar pagos en local.");
  if (mode === "demo") {
    check(
      !key && !secret,
      "Retira las claves de Stripe para usar el simulador.",
    );
    return { mode };
  }
  check(
    mode === "stripe" && /^sk_test_.+/.test(key) && /^whsec_.+/.test(secret),
    "Stripe requiere STRIPE_SECRET_KEY de pruebas y STRIPE_WEBHOOK_SECRET.",
  );
  const origin = new URL(env.MIGA_URL || `http://${host}:${port}`);
  check(
    ["localhost", "127.0.0.1"].includes(origin.hostname) &&
      origin.protocol === "http:" &&
      Number(origin.port || 80) === port &&
      origin.href === origin.origin + "/",
    "Revisa la URL local de MIGA_URL.",
  );
  return {
    mode,
    origin: origin.origin,
    secret,
    stripe: new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 }),
  };
}

function basket(data) {
  check(
    data.consent === true,
    "Confirma las condiciones de la compra de prueba.",
  );
  const [name, email, phone] = contact(data);
  check(phone, "Indica un teléfono de contacto.");
  const { method } = data;
  check(
    ["pickup", "shipping"].includes(method),
    "Elige cómo recibir el pedido.",
  );
  let address = null;
  if (method === "shipping") {
    const zip = field(data.zip, 5, true);
    check(
      /^(?:0[1-9]|[1-4]\d|50)\d{3}$/.test(zip) && !/^(07|35|38)/.test(zip),
      "El envío de prueba solo está disponible en España peninsular.",
    );
    address = {
      street: field(data.street, 160, true),
      city: field(data.city, 90, true),
      zip,
    };
  }
  check(
    Array.isArray(data.items) &&
      data.items.length &&
      data.items.length <= maxUnits,
    "Carrito no válido.",
  );
  let units = 0,
    subtotal = 0;
  const seen = new Set();
  const items = data.items.map((entry) => {
    check(entry && typeof entry === "object");
    const { piece, fabric, quantity } = entry;
    const product = pieces.find((p) => p.id === piece);
    check(
      product && Number.isInteger(fabric) && fabrics[fabric],
      "Modelo o tapicería no disponible.",
    );
    const variant = piece + "-" + fabric;
    check(
      !seen.has(variant) &&
        Number.isSafeInteger(quantity) &&
        quantity > 0 &&
        (units += quantity) <= maxUnits,
      "Revisa las cantidades del carrito.",
    );
    seen.add(variant);
    const unit = product.price * 100;
    subtotal += unit * quantity;
    // La descripción y el precio históricos no dependen de cambios posteriores del catálogo.
    return {
      piece,
      fabric,
      quantity,
      unit,
      width: product.width,
      name: product.name + " · " + product.size + " · " + fabrics[fabric].name,
    };
  });
  const shipping = method === "shipping" ? deliveryFee : 0;
  const total = subtotal + shipping;
  check(
    data.expectedTotal === total,
    "El importe ha cambiado. Actualiza la página para revisar el carrito.",
    409,
  );
  return {
    buyer: { name, email, phone, address },
    items,
    method,
    shipping,
    total,
    vat: Math.round((total * vatRate) / (100 + vatRate)),
  };
}

function stripeParams(row, origin) {
  const items = JSON.parse(row.items);
  const line_items = items.map((item) => ({
    quantity: item.quantity,
    price_data: {
      currency: "eur",
      unit_amount: item.unit,
      product_data: { name: item.name },
    },
  }));
  if (row.shipping)
    line_items.push({
      quantity: 1,
      price_data: {
        currency: "eur",
        unit_amount: row.shipping,
        product_data: { name: "Envío peninsular" },
      },
    });
  const target = origin + "/compra#" + row.id;
  return {
    mode: "payment",
    payment_method_types: ["card"],
    locale: "es",
    line_items,
    client_reference_id: row.id,
    metadata: { miga_order: row.id },
    payment_intent_data: { metadata: { miga_order: row.id } },
    customer_email: JSON.parse(row.buyer).email,
    success_url: target,
    cancel_url: target,
  };
}

async function provider(fn) {
  try {
    return await fn();
  } catch {
    // Nunca devolver errores de Stripe que puedan contener datos del cliente.
    check(
      false,
      "No se pudo confirmar la operación con Stripe. Vuelve a consultar el pedido.",
      502,
    );
  }
}

function createOrders(db, transaction, payments) {
  const { mode, stripe, secret } = payments;
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, accessHash TEXT NOT NULL UNIQUE, created TEXT NOT NULL,
      buyer TEXT NOT NULL, items TEXT NOT NULL, method TEXT NOT NULL,
      shipping INTEGER NOT NULL, total INTEGER NOT NULL, vat INTEGER NOT NULL,
      provider TEXT NOT NULL, sessionId TEXT UNIQUE, intent TEXT UNIQUE,
      payment TEXT NOT NULL DEFAULT 'pending', delivery TEXT NOT NULL DEFAULT 'new',
      refunded INTEGER NOT NULL DEFAULT 0, refundId TEXT UNIQUE,
      revision INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS order_events (
      id INTEGER PRIMARY KEY, orderId TEXT NOT NULL REFERENCES orders(id),
      created TEXT NOT NULL, description TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS order_timeline ON order_events(orderId,id);
    CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, created TEXT NOT NULL);
  `);
  const inventory = createInventory(db, transaction);
  const demoLifetime = 30 * 60 * 1000;
  const now = () => new Date().toISOString();
  const get = (id) => db.prepare("SELECT * FROM orders WHERE id=?").get(id);
  const log = (id, text) =>
    db
      .prepare(
        "INSERT INTO order_events(orderId,created,description) VALUES(?,?,?)",
      )
      .run(id, now(), text);
  function details(row, privateView = false, history) {
    const {
      id,
      created,
      method,
      shipping,
      total,
      vat,
      payment,
      delivery,
      refunded,
      revision,
      provider,
    } = row;
    const result = {
      id,
      created,
      method,
      shipping,
      total,
      vat,
      payment,
      delivery,
      refunded,
      provider,
      items: JSON.parse(row.items),
    };
    const reserved =
      row.reserved ??
      db
        .prepare(
          "SELECT coalesce(sum(quantity),0) AS qty FROM reservations WHERE orderId=?",
        )
        .get(id).qty;
    if (payment === "pending" && provider === "demo" && reserved)
      result.holdUntil = new Date(
        Date.parse(created) + demoLifetime,
      ).toISOString();
    if (privateView) {
      result.buyer = JSON.parse(row.buyer);
      result.reserved = reserved;
      result.revision = revision;
      result.history =
        history ??
        db
          .prepare(
            "SELECT created,description FROM order_events WHERE orderId=? ORDER BY id DESC",
          )
          .all(id);
    }
    return result;
  }
  function change(row, patch, description) {
    // Solo se llama dentro de una transacción, sin esperar a la red.
    const updated = { ...row, ...patch };
    const result = db
      .prepare(
        `UPDATE orders SET payment=?,delivery=?,intent=?,refunded=?,refundId=?,revision=revision+1
      WHERE id=? AND revision=?`,
      )
      .run(
        updated.payment,
        updated.delivery,
        updated.intent,
        updated.refunded,
        updated.refundId,
        row.id,
        row.revision,
      );
    check(result.changes, "El pedido ha cambiado. Actualiza el panel.", 409);
    inventory.settle(updated);
    log(row.id, description);
    return get(row.id);
  }

  // Una sesión de Stripe solo se libera con confirmación del proveedor.
  // El simulador limpia las reservas abandonadas al atender la siguiente consulta.
  function expire() {
    const cutoff = new Date(Date.now() - demoLifetime).toISOString();
    const stale = db
      .prepare(
        "SELECT * FROM orders WHERE provider='demo' AND payment='pending' AND created<=? AND id IN (SELECT orderId FROM reservations)",
      )
      .all(cutoff);
    if (stale.length)
      transaction(() => {
        for (const row of stale)
          change(row, { payment: "expired" }, "Reserva de prueba caducada");
      });
  }

  function applySession(id, session) {
    const row = get(id);
    check(
      row &&
        row.provider === "stripe" &&
        session.livemode === false &&
        session.id === row.sessionId &&
        session.client_reference_id === id &&
        session.metadata?.miga_order === id &&
        session.currency === "eur" &&
        session.amount_total === row.total &&
        session.mode === "payment",
      "La sesión de Stripe no corresponde al pedido.",
      409,
    );
    if (row.payment !== "pending") return row;
    if (session.status === "expired")
      return change(row, { payment: "expired" }, "Sesión caducada");
    if (session.status !== "complete" || session.payment_status !== "paid")
      return row;
    const intent = session.payment_intent;
    check(
      typeof intent === "string" && intent.startsWith("pi_"),
      "Pago sin referencia.",
      409,
    );
    return change(
      row,
      { payment: "paid", intent },
      "Pago confirmado por Stripe",
    );
  }

  async function checkout(row) {
    check(
      row.provider === mode && mode !== "off",
      "Modo de pago no disponible.",
      409,
    );
    if (mode === "demo" || row.payment !== "pending")
      return { order: details(row) };
    let session;
    if (row.sessionId) {
      session = await provider(() =>
        stripe.checkout.sessions.retrieve(row.sessionId),
      );
    } else {
      // Stripe retiene la clave de idempotencia al menos 24 h. Fuera de ese plazo
      // jamás creamos una segunda sesión para una respuesta perdida.
      if (Date.now() - Date.parse(row.created) >= 86400000) {
        const expired = transaction(() =>
          change(row, { payment: "expired" }, "Creación de sesión caducada"),
        );
        return { order: details(expired) };
      }
      // La clave y los parámetros son estables aunque se pierda la primera respuesta.
      session = await provider(() =>
        stripe.checkout.sessions.create(stripeParams(row, payments.origin), {
          idempotencyKey: "miga-" + row.id,
        }),
      );
      check(
        session.livemode === false && typeof session.id === "string",
        "Sesión de pruebas no válida.",
        502,
      );
      db.prepare(
        "UPDATE orders SET sessionId=? WHERE id=? AND sessionId IS NULL",
      ).run(session.id, row.id);
    }
    row = transaction(() => applySession(row.id, session));
    if (row.payment !== "pending" || session.status !== "open")
      return { order: details(row) };
    check(
      typeof session.url === "string" &&
        session.url.startsWith("https://checkout.stripe.com/"),
      "Destino de Stripe no válido.",
      502,
    );
    return { order: details(row), checkoutUrl: session.url };
  }

  async function cancel(row) {
    check(row.payment === "pending", "El pedido ya no está pendiente.", 409);
    check(
      row.provider === mode && mode !== "off",
      "Proveedor no disponible.",
      409,
    );
    if (mode === "stripe") {
      // Nunca anular localmente una sesión que aún pueda recibir un pago.
      if (!row.sessionId) {
        await checkout(row);
        row = get(row.id);
      }
      if (row.payment !== "pending") return row;
      const session = await provider(() =>
        stripe.checkout.sessions.expire(row.sessionId),
      );
      check(
        session.id === row.sessionId && session.status === "expired",
        "La sesión sigue abierta.",
        409,
      );
    }
    return transaction(() => {
      const latest = get(row.id);
      if (latest.payment !== "pending") return latest;
      return change(latest, { payment: "cancelled" }, "Pedido cancelado");
    });
  }

  async function guest(path, data) {
    check(
      typeof data.key === "string" && /^[a-f0-9]{64}$/.test(data.key),
      "Identificador no válido.",
    );
    const hash = createHash("sha256").update(data.key).digest("hex");
    let row = db.prepare("SELECT * FROM orders WHERE accessHash=?").get(hash);
    if (path === "/api/checkout") {
      check(mode !== "off", "Compras desactivadas.", 503);
      const { buyer, items, method, shipping, total, vat } = basket(data);
      if (row) {
        check(
          row.buyer === JSON.stringify(buyer) &&
            row.items === JSON.stringify(items) &&
            row.method === method &&
            row.total === total,
          "Ya hay un pedido con otros datos. Revísalo antes de continuar.",
          409,
        );
      } else {
        const id = randomBytes(8).toString("hex");
        row = transaction(() => {
          db.prepare(
            `INSERT INTO orders(id,accessHash,created,buyer,items,method,shipping,total,vat,provider)
            VALUES(?,?,?,?,?,?,?,?,?,?)`,
          ).run(
            id,
            hash,
            now(),
            JSON.stringify(buyer),
            JSON.stringify(items),
            method,
            shipping,
            total,
            vat,
            mode,
          );
          inventory.reserve(id, items);
          log(
            id,
            "Pedido registrado · " +
              (mode === "demo" ? "Simulador" : "Stripe Test"),
          );
          return get(id);
        });
      }
      return checkout(row);
    }
    if (!row && path === "/api/order" && data.optional === true)
      return { order: null };
    check(row, "Pedido no encontrado.", 404);
    if (path === "/api/order/cancel")
      return { order: details(await cancel(row)) };
    if (path === "/api/order/simulate") {
      check(
        mode === "demo" && row.provider === "demo",
        "Simulación no disponible.",
        403,
      );
      check(["paid", "declined"].includes(data.result));
      check(row.payment === "pending", "El pedido ya se ha procesado.", 409);
      row = transaction(() =>
        data.result === "paid"
          ? change(row, { payment: "paid" }, "Pago simulado")
          : change(row, {}, "Intento rechazado en el simulador"),
      );
    }
    if (
      row.payment === "pending" &&
      row.provider === "stripe" &&
      mode === "stripe"
    )
      return checkout(row);
    return { order: details(row) };
  }

  function refundResult(row, refund) {
    if (
      row.payment !== "refunding" ||
      (row.refundId && row.refundId !== refund.id)
    )
      return row;
    check(
      refund.payment_intent === row.intent &&
        refund.amount === row.total &&
        refund.currency === "eur" &&
        typeof refund.id === "string",
      "Reembolso no válido.",
      409,
    );
    if (refund.status === "succeeded")
      return change(
        row,
        { payment: "refunded", refunded: row.total, refundId: refund.id },
        "Reembolso total confirmado",
      );
    if (["failed", "canceled"].includes(refund.status))
      return change(
        row,
        { payment: "paid", refundId: null },
        "Reembolso fallido",
      );
    if (!row.refundId)
      return change(
        row,
        { refundId: refund.id },
        "Reembolso pendiente en Stripe",
      );
    return row;
  }

  async function refund(row) {
    check(
      row.provider === mode && mode !== "off",
      "Proveedor no disponible.",
      409,
    );
    check(
      ["paid", "refunding"].includes(row.payment),
      "Solo se admiten reembolsos totales de pedidos pagados.",
      409,
    );
    if (mode === "demo")
      return transaction(() =>
        change(
          row,
          { payment: "refunded", refunded: row.total },
          "Reembolso simulado",
        ),
      );
    if (row.payment === "paid") {
      row = transaction(() =>
        change(row, { payment: "refunding" }, "Reembolso solicitado"),
      );
    }
    const result = await provider(() =>
      row.refundId
        ? stripe.refunds.retrieve(row.refundId)
        : stripe.refunds.create(
            { payment_intent: row.intent, amount: row.total },
            { idempotencyKey: "refund-" + row.id + "-" + row.revision },
          ),
    );
    return transaction(() => refundResult(get(row.id), result));
  }

  async function manage(id, data) {
    const row = get(id);
    check(row, "Pedido no encontrado.", 404);
    check(
      row.revision === data.revision,
      "El pedido ha cambiado. Actualiza el panel.",
      409,
    );
    let updated;
    if (data.action === "cancel") updated = await cancel(row);
    else if (data.action === "refund") updated = await refund(row);
    else if (data.action === "sync") {
      await checkout(row);
      updated = get(id);
    } else {
      const next = nextStep(row.delivery, row.method);
      check(
        data.action === "advance" && row.payment === "paid" && next,
        "No se puede avanzar este pedido.",
        409,
      );
      updated = transaction(() =>
        change(row, { delivery: next }, deliveryLabels[next]),
      );
    }
    return details(updated, true);
  }

  async function webhook(raw, signature) {
    check(mode === "stripe", "Ruta no disponible.", 404);
    let event;
    try {
      event = stripe.webhooks.constructEvent(raw, signature, secret);
    } catch {
      check(false, "Firma de Stripe no válida.");
    }
    check(
      event.livemode === false && typeof event.id === "string",
      "Solo se aceptan eventos de prueba.",
    );
    const object = event.data.object;
    transaction(() => {
      if (
        !db
          .prepare(
            "INSERT OR IGNORE INTO stripe_events(id,created) VALUES(?,?)",
          )
          .run(event.id, now()).changes
      )
        return;
      if (
        [
          "checkout.session.completed",
          "checkout.session.async_payment_succeeded",
          "checkout.session.expired",
        ].includes(event.type)
      ) {
        const id = object.metadata?.miga_order;
        if (!id) return;
        // Si el evento se adelantó a la respuesta de creación, Stripe deberá reintentarlo.
        check(get(id)?.sessionId, "Sesión aún no disponible.", 503);
        applySession(id, object);
      } else if (
        ["charge.refunded", "refund.updated", "refund.failed"].includes(
          event.type,
        )
      ) {
        if (typeof object.payment_intent !== "string") return;
        const row = db
          .prepare("SELECT * FROM orders WHERE intent=? AND provider='stripe'")
          .get(object.payment_intent);
        if (!row) {
          if (object.metadata?.miga_order)
            check(false, "Pago todavía sin conciliar.", 503);
          return;
        }
        if (event.type !== "charge.refunded") {
          if (row.refundId === object.id) refundResult(row, object);
          return;
        }
        // Un cargo puede marcarse como devuelto antes de que el reembolso
        // solicitado en el CRM sea definitivo. Se confirma con el objeto Refund.
        if (row.payment === "refunding") return;
        const amount = object.amount_refunded;
        check(
          object.currency === "eur" &&
            object.amount === row.total &&
            Number.isSafeInteger(amount) &&
            amount <= row.total,
        );
        if (amount <= row.refunded) return;
        const payment = amount === row.total ? "refunded" : "partial";
        change(row, { payment, refunded: amount }, paymentLabels[payment]);
      }
    });
  }
  function list() {
    const timeline = new Map();
    for (const { orderId, ...entry } of db
      .prepare(
        "SELECT orderId,created,description FROM order_events ORDER BY id DESC",
      )
      .iterate()) {
      if (!timeline.has(orderId)) timeline.set(orderId, []);
      timeline.get(orderId).push(entry);
    }
    return db
      .prepare(
        "SELECT o.*,coalesce(h.qty,0) reserved FROM orders o LEFT JOIN (SELECT orderId,sum(quantity) qty FROM reservations GROUP BY orderId) h ON h.orderId=o.id ORDER BY created DESC",
      )
      .all()
      .map((row) => details(row, true, timeline.get(row.id) ?? []));
  }
  return { guest, manage, webhook, list, inventory, expire };
}
module.exports = { paymentConfig, createOrders };
