const { pieces, fabrics, sku, cents } = require("./catalog");
const { check, field } = require("./validation");

const variants = pieces.flatMap((p) =>
  fabrics.map((f, index) => ({
    sku: sku(p.id, index),
    piece: p.id,
    fabric: index,
    name: [p.name, p.size, f.name].join(" · "),
  })),
);
const now = () => new Date().toISOString();
function units(value, min = 0) {
  check(
    Number.isSafeInteger(value) && value >= min && value <= 99999,
    "Revisa las unidades.",
  );
  return value;
}
function createInventory(db, transaction) {
  transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS stock(
        sku TEXT PRIMARY KEY, tracked INTEGER NOT NULL DEFAULT 0,
        physical INTEGER NOT NULL DEFAULT 0 CHECK(physical BETWEEN 0 AND 99999),
        minimum INTEGER NOT NULL DEFAULT 1, target INTEGER NOT NULL DEFAULT 5,
        revision INTEGER NOT NULL DEFAULT 1
      ) STRICT;
      CREATE TABLE IF NOT EXISTS reservations(
        orderId TEXT NOT NULL REFERENCES orders(id), sku TEXT NOT NULL REFERENCES stock(sku),
        quantity INTEGER NOT NULL CHECK(quantity>0), PRIMARY KEY(orderId,sku)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS supplies(
        id INTEGER PRIMARY KEY, sku TEXT NOT NULL REFERENCES stock(sku),
        supplier TEXT NOT NULL, unitCost INTEGER NOT NULL CHECK(unitCost BETWEEN 1 AND 99999999), expected TEXT NOT NULL, created TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK(quantity>0), received INTEGER NOT NULL DEFAULT 0 CHECK(received BETWEEN 0 AND quantity),
        cancelled INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE TABLE IF NOT EXISTS movements(
        id INTEGER PRIMARY KEY, sku TEXT NOT NULL REFERENCES stock(sku),
        created TEXT NOT NULL, reason TEXT NOT NULL, delta INTEGER NOT NULL,
        held INTEGER NOT NULL, balance INTEGER NOT NULL, reserved INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS movement_history ON movements(sku,id);
      CREATE INDEX IF NOT EXISTS supplies_by_sku ON supplies(sku,id);
      CREATE VIEW IF NOT EXISTS balances AS
        SELECT s.*,coalesce(h.reserved,0) reserved,coalesce(p.incoming,0) incoming FROM stock s
        LEFT JOIN (SELECT sku,sum(quantity) reserved FROM reservations GROUP BY sku) h USING(sku)
        LEFT JOIN (SELECT sku,sum(quantity-received) incoming FROM supplies WHERE cancelled=0 GROUP BY sku) p USING(sku);
      PRAGMA user_version=1;
    `);
    const insert = db.prepare("INSERT OR IGNORE INTO stock(sku) VALUES(?)");
    for (const variant of variants) insert.run(variant.sku);
  });
  const get = (code) =>
    db.prepare("SELECT * FROM balances WHERE sku=?").get(code);
  function list() {
    const balances = new Map(
      db
        .prepare("SELECT * FROM balances")
        .all()
        .map((row) => [row.sku, row]),
    );
    const holds = Map.groupBy(
      db
        .prepare(
          "SELECT sku,orderId,quantity FROM reservations ORDER BY orderId",
        )
        .all(),
      (row) => row.sku,
    );
    const pending = Map.groupBy(
      db
        .prepare(
          "SELECT * FROM supplies WHERE cancelled=0 AND received<quantity ORDER BY expected,id",
        )
        .all(),
      (row) => row.sku,
    );
    return variants.map((variant) => {
      const row = balances.get(variant.sku);
      const available = row.physical - row.reserved;
      const projected = available + row.incoming;
      const supplies = pending.get(row.sku) ?? [];
      const incomingCost = supplies.reduce(
        (sum, p) => sum + (p.quantity - p.received) * p.unitCost,
        0,
      );
      return {
        ...variant,
        ...row,
        tracked: Boolean(row.tracked),
        available,
        suggested:
          row.tracked && projected <= row.minimum ? row.target - projected : 0,
        incomingCost,
        reservations: holds.get(row.sku) ?? [],
        supplies,
      };
    });
  }
  function availability() {
    return db
      .prepare(
        "SELECT sku,physical-reserved AS available FROM balances WHERE tracked=1",
      )
      .all();
  }
  function history(code) {
    return db
      .prepare("SELECT * FROM movements WHERE sku=? ORDER BY id DESC LIMIT 50")
      .all(code);
  }
  // Movimientos, reservas y pedido comparten la misma transacción de escritura.
  function record(code, reason, delta = 0, held = 0) {
    const row = get(code);
    const balance = row.physical + delta;
    check(
      balance >= row.reserved,
      "Hay unidades reservadas. Revisa las entregas pendientes.",
      409,
    );
    check(
      balance + row.incoming <= 99999,
      "La capacidad máxima por referencia es de 99.999 unidades.",
      409,
    );
    db.prepare(
      "UPDATE stock SET physical=?,revision=revision+1 WHERE sku=?",
    ).run(balance, code);
    db.prepare(
      "INSERT INTO movements(sku,created,reason,delta,held,balance,reserved) VALUES(?,?,?,?,?,?,?)",
    ).run(code, now(), reason, delta, held, balance, row.reserved);
  }
  function reserve(orderId, items) {
    for (const item of items) {
      const code = sku(item.piece, item.fabric);
      const row = get(code);
      if (!row.tracked) continue;
      const available = row.physical - row.reserved;
      check(
        available >= item.quantity,
        item.name +
          " · Disponibles: " +
          available +
          ". Revisa el carrito o pide un presupuesto.",
        409,
      );
      db.prepare(
        "INSERT INTO reservations(orderId,sku,quantity) VALUES(?,?,?)",
      ).run(orderId, code, item.quantity);
      record(code, "Reserva · MIGA-" + orderId, 0, item.quantity);
    }
  }
  function settle(order) {
    const release = ["expired", "cancelled", "refunded"].includes(
      order.payment,
    );
    const shipped = ["sent", "delivered"].includes(order.delivery);
    if (!release && !shipped) return;
    const rows = db
      .prepare(
        "DELETE FROM reservations WHERE orderId=? RETURNING sku,quantity",
      )
      .all(order.id);
    for (const row of rows) {
      record(
        row.sku,
        (shipped ? "Salida" : "Liberación") + " · MIGA-" + order.id,
        shipped ? -row.quantity : 0,
        -row.quantity,
      );
    }
  }
  function update(data) {
    const { action, sku: code } = data;
    check(
      variants.some((v) => v.sku === code),
      "Referencia desconocida.",
    );
    return transaction(() => {
      const row = get(code);
      check(
        row.revision === data.revision,
        "El inventario ha cambiado. Cierra la ficha y actualiza el panel.",
        409,
      );
      if (action === "configure") {
        const { tracked, minimum, target } = data;
        check(
          typeof tracked === "boolean" && units(target, 1) > units(minimum),
          "El objetivo debe superar el mínimo.",
        );
        check(
          tracked || !(row.physical || row.reserved || row.incoming),
          "Deja el saldo a cero y cierra las compras antes de pasar a bajo pedido.",
          409,
        );
        db.prepare(
          "UPDATE stock SET tracked=?, minimum=?,target=? WHERE sku=?",
        ).run(Number(tracked), minimum, target, code);
        record(
          code,
          tracked
            ? "Almacén · mínimo " + minimum + " · objetivo " + target
            : "Bajo pedido",
        );
      } else {
        check(row.tracked, "Activa el control de almacén.", 409);
        if (action === "count") {
          const delta = units(data.quantity) - row.physical;
          check(delta !== 0, "El recuento coincide con las existencias.");
          record(code, "Recuento · " + field(data.reason, 140, true), delta);
        } else if (action === "buy") {
          const supplier = field(data.supplier, 90, true),
            expected = field(data.expected, 10, true);
          check(
            /^\d{4}-\d{2}-\d{2}$/.test(expected) &&
              Number.isFinite(Date.parse(expected)) &&
              new Date(expected).toISOString().slice(0, 10) === expected,
            "Fecha de entrega no válida.",
          );
          const quantity = units(data.quantity, 1);
          const { unitCost } = data;
          check(
            Number.isSafeInteger(unitCost) &&
              unitCost >= 1 &&
              unitCost <= 99999999,
            "Coste unitario no válido.",
          );
          const { lastInsertRowid } = db
            .prepare(
              "INSERT INTO supplies(sku,supplier,expected,created,quantity,unitCost) VALUES(?,?,?,?,?,?)",
            )
            .run(code, supplier, expected, now(), quantity, unitCost);
          record(
            code,
            "Compra #" +
              lastInsertRowid +
              " · " +
              supplier +
              " · " +
              quantity +
              " × " +
              cents(unitCost) +
              " sin IVA · " +
              expected,
          );
        } else {
          check(
            ["receive", "cancel"].includes(action) &&
              Number.isSafeInteger(data.id),
          );
          const supply = db
            .prepare(
              "SELECT * FROM supplies WHERE sku=? AND id=? AND cancelled=0 AND received<quantity",
            )
            .get(code, data.id);
          check(supply, "La compra no está pendiente.", 409);
          const remaining = supply.quantity - supply.received;
          const ref = " #" + supply.id + " · " + supply.supplier;
          if (action === "receive") {
            const quantity = units(data.quantity, 1);
            check(
              quantity <= remaining,
              "No se pueden recibir más unidades de las pendientes.",
              409,
            );
            db.prepare(
              "UPDATE supplies SET received=received+? WHERE id=?",
            ).run(quantity, supply.id);
            record(
              code,
              "Recepción" +
                ref +
                " · " +
                cents(supply.unitCost * quantity) +
                " sin IVA",
              quantity,
            );
          } else {
            db.prepare("UPDATE supplies SET cancelled=1 WHERE id=?").run(
              supply.id,
            );
            record(code, "Cancelación" + ref + " · " + remaining + " uds.");
          }
        }
      }
      return { rows: list(), history: history(code) };
    });
  }
  return { list, history, update, reserve, settle, availability };
}
module.exports = { createInventory };
