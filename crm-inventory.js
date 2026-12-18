"use strict";
function createStockPanel() {
  const dialog = $("#stock-dialog"),
    body = $("#stock-body"),
    filter = $("#stock-filter");
  let rows = [],
    filtered = [],
    generation = 0,
    detailVersion = 0;
  const late = (row) => row.supplies.some((s) => s.expected < today());
  const total = (key) => rows.reduce((sum, row) => sum + row[key], 0);
  const filters = {
    all: () => true,
    tracked: (r) => r.tracked,
    low: (r) => r.suggested > 0,
    incoming: (r) => r.incoming > 0,
    late,
    held: (r) => r.reserved > 0,
    custom: (r) => !r.tracked,
  };
  $("#stock-close").onclick = () => dialog.close();
  filter.onchange = () => render();
  function clear() {
    generation++;
    detailVersion++;
    rows = filtered = [];
    dialog.close();
    body.replaceChildren();
    for (const id of ["heading", "free", "held", "incoming", "low", "summary"])
      $("#stock-" + id).textContent = "";
  }
  async function fetchRows() {
    const token = ++generation;
    const result = await api("inventory");
    if (token === generation) rows = result;
  }
  async function refresh() {
    $("#status").textContent = "";
    try {
      await fetchRows();
      render();
    } catch (error) {
      if (!$("#workspace").hidden) $("#status").textContent = error.message;
    }
  }
  function status(row) {
    if (!row.tracked) return ["Bajo pedido", ""];
    if (late(row)) return ["Con retraso", "stage4"];
    if (row.suggested) return ["Reponer " + row.suggested, "stage2"];
    if (row.incoming) return ["En tránsito", "stage1"];
    return ["Suficiente", "stage3"];
  }
  const priority = (row) =>
    !row.tracked
      ? 5
      : late(row)
        ? 0
        : row.suggested
          ? 1
          : row.incoming
            ? 2
            : row.reserved
              ? 3
              : 4;
  function thumbnail(row) {
    const img = element("img");
    img.src = "/" + row.piece + ".webp";
    img.alt = "";
    img.style.filter = fabrics[row.fabric].filter;
    return img;
  }
  function renderStock(search, results) {
    $("#stock-free").textContent = total("available");
    $("#stock-held").textContent = total("reserved");
    $("#stock-low").textContent = rows.filter(filters.low).length;
    $("#stock-incoming").textContent = total("incoming");
    filtered = rows
      .filter(
        (r) =>
          filters[filter.value](r) &&
          normalize(
            [r.name, r.sku, ...r.supplies.map((s) => s.supplier)].join(" "),
          ).includes(search),
      )
      .sort((a, b) => priority(a) - priority(b));
    $("#export-stock").disabled = !filtered.length;
    const cost = filtered.reduce((sum, r) => sum + r.incomingCost, 0);
    $("#stock-summary").replaceChildren(
      element(
        "strong",
        filtered.length + " de " + rows.length + " referencias",
      ),
      element("small", "Por recibir · " + catalog.cents(cost) + " sin IVA"),
    );
    if (!filtered.length) {
      results.append(
        element(
          "p",
          rows.length
            ? "No hay referencias con estos filtros."
            : "Consultando el almacén…",
          "empty",
        ),
      );
      return;
    }
    const header = element("div", null, "stock-row stock-columns");
    const columns = ["Físico", "Reservado", "Disponible", "En camino"];
    for (const label of ["Modelo y tapicería", ...columns, "Reposición", ""])
      header.append(element("span", label));
    results.append(header);
    for (const row of filtered) {
      const button = element("button", null, "stock-row");
      const label = element("div", null, "stock-label");
      const title = element("strong", row.name);
      const arrival = row.supplies[0];
      title.append(
        element(
          "small",
          row.sku +
            (arrival
              ? " · " +
                arrival.supplier +
                " · " +
                date(arrival.expected + "T12:00")
              : ""),
        ),
      );
      label.append(thumbnail(row), title);
      button.append(label);
      for (const [index, key] of [
        "physical",
        "reserved",
        "available",
        "incoming",
      ].entries()) {
        const value = element(
          key === "available" ? "strong" : "span",
          null,
          "stock-number",
        );
        value.append(
          element("small", columns[index]),
          row.tracked ? String(row[key]) : "—",
        );
        button.append(value);
      }
      const [text, style] = status(row);
      button.setAttribute(
        "aria-label",
        row.name +
          " · " +
          row.sku +
          " · " +
          text +
          (row.tracked
            ? " · " +
              columns
                .map(
                  (col, i) =>
                    col +
                    " " +
                    [row.physical, row.reserved, row.available, row.incoming][
                      i
                    ],
                )
                .join(" · ")
            : ""),
      );
      button.append(
        element("span", text, "tag " + style),
        element("span", "↗", "go"),
      );
      button.onclick = () => open(row);
      results.append(button);
    }
  }
  $("#export-stock").onclick = () => {
    // Solo valores numéricos y campos controlados del catálogo.
    const cells = [
      [
        "Referencia",
        "Producto",
        "Control",
        "Físico",
        "Reservado",
        "Disponible",
        "En camino",
        "Mínimo",
        "Objetivo",
        "Sugerido",
        "Coste pendiente sin IVA (EUR)",
        "Próxima entrega",
      ],
      ...filtered.map((r) => [
        r.sku,
        r.name,
        r.tracked ? "Almacén" : "Bajo pedido",
        r.physical,
        r.reserved,
        r.available,
        r.incoming,
        r.tracked ? r.minimum : "",
        r.tracked ? r.target : "",
        r.suggested,
        (r.incomingCost / 100).toFixed(2).replace(".", ","),
        r.supplies[0]?.expected || "",
      ]),
    ];
    const csv = cells
      .map((row) =>
        row
          .map((value) => '"' + String(value).replaceAll('"', '""') + '"')
          .join(";"),
      )
      .join("\r\n");
    const a = element("a");
    a.href = URL.createObjectURL(
      new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
    );
    a.download = "miga-inventario-" + today() + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  async function open(row) {
    const version = ++detailVersion;
    display(row, null);
    try {
      const history = await api("inventory/" + row.sku);
      if (version === detailVersion && dialog.open) timeline(history);
    } catch (error) {
      if (version === detailVersion && dialog.open)
        $("#stock-log").textContent = error.message;
    }
  }
  function timeline(history) {
    const log = $("#stock-log");
    log.replaceChildren(element("h3", "Últimos movimientos"));
    if (!history.length) log.append(element("p", "Aún no hay movimientos."));
    for (const entry of history) {
      const line = element("p", entry.reason);
      const delta = entry.delta
        ? " · " + (entry.delta > 0 ? "+" : "") + entry.delta + " uds."
        : "";
      line.append(
        element(
          "small",
          dateTime(entry.created) +
            delta +
            " · Físico " +
            entry.balance +
            " · Reservado " +
            entry.reserved,
        ),
      );
      log.append(line);
    }
  }
  function display(row, history, notice = "") {
    $("#stock-heading").textContent = row.name;
    const summary = element("div", null, "stock-label stock-card");
    const numbers = element(
      "strong",
      row.sku + " · " + (row.tracked ? "Almacén" : "Bajo pedido"),
    );
    numbers.append(
      element(
        "small",
        row.tracked
          ? row.physical +
              " en almacén · " +
              row.reserved +
              " reservadas · " +
              row.available +
              " disponibles"
          : "Sin límite de unidades. Activa el control para registrar existencias.",
      ),
    );
    summary.append(thumbnail(row), numbers);
    const message = element("p", notice);
    message.setAttribute("role", "status");
    body.replaceChildren(summary, message);
    function input(
      parent,
      name,
      title,
      type = "number",
      value = "",
      min = 0,
      max = 99999,
    ) {
      const label = element("label", title);
      const field = element("input");
      Object.assign(field, { type, name, value, required: true });
      if (type === "number") Object.assign(field, { min, max });
      if (type === "text") field.maxLength = max;
      label.append(field);
      parent.querySelector(".stock-actions").before(label);
      return field;
    }
    function section(title, expanded = false) {
      const details = element("details");
      details.open = expanded;
      details.append(element("summary", title));
      body.append(details);
      return details;
    }
    function form(parent, action, text, extra = {}) {
      const f = element("form", null, "grid");
      f.dataset.action = action;
      const submit = element("button", text, "primary");
      const alert = element("p", null, "wide");
      alert.setAttribute("role", "alert");
      const footer = element("div", null, "stock-actions wide");
      footer.append(submit);
      f.append(footer, alert);
      parent.append(f);
      submit.type = "submit";
      f.onsubmit = async (e) => {
        e.preventDefault();
        const data = { ...extra, action, sku: row.sku, revision: row.revision };
        for (const field of f.querySelectorAll("input"))
          data[field.name] =
            field.type === "number"
              ? field.valueAsNumber
              : field.type === "checkbox"
                ? field.checked
                : field.value;
        if (action === "buy") data.unitCost = Math.round(data.unitCost * 100);
        if (
          action === "cancel" &&
          !confirm("¿Cancelar las unidades pendientes de esta compra?")
        )
          return;
        if (
          action === "count" &&
          data.quantity < row.physical &&
          !confirm("¿Reducir el saldo físico a " + data.quantity + " unidades?")
        )
          return;
        const buttons = body.querySelectorAll("button");
        buttons.forEach((b) => (b.disabled = true));
        const version = ++detailVersion;
        alert.textContent = "";
        try {
          const result = await api("inventory", "POST", data);
          generation++;
          rows = result.rows;
          render();
          if (version === detailVersion && dialog.open)
            display(
              rows.find((r) => r.sku === row.sku),
              result.history,
              "Movimiento guardado.",
            );
        } catch (error) {
          alert.textContent = error.message;
        } finally {
          buttons.forEach((b) => (b.disabled = false));
        }
      };
      return f;
    }
    if (row.tracked) {
      if (row.suggested)
        body.append(
          element(
            "p",
            "Reponer " +
              row.suggested +
              " unidades para alcanzar el objetivo de " +
              row.target +
              ".",
            "stock-tip",
          ),
        );
      if (row.reservations.length) {
        const holds = section("Pedidos con reserva", true);
        for (const hold of row.reservations) {
          const ref = "MIGA-" + hold.orderId;
          const link = element(
            "button",
            ref + " · " + hold.quantity + " uds. ↗",
          );
          link.onclick = () => {
            dialog.close();
            $("#orders").click();
            $("#search").value = ref;
            render();
            $("#refresh").click();
          };
          holds.append(link);
        }
      }
      for (const supply of row.supplies) {
        const left = supply.quantity - supply.received;
        const panel = section(
          "Compra #" + supply.id + " · " + supply.supplier,
          true,
        );
        panel.append(
          element(
            "p",
            supply.received +
              " de " +
              supply.quantity +
              " recibidas · " +
              date(supply.expected + "T12:00"),
            supply.expected < today() ? "late" : "",
          ),
        );
        panel.append(
          element(
            "p",
            left +
              " × " +
              catalog.cents(supply.unitCost) +
              " · Pendiente " +
              catalog.cents(left * supply.unitCost) +
              " sin IVA",
          ),
        );
        const receive = form(panel, "receive", "Registrar recepción", {
          id: supply.id,
        });
        input(
          receive,
          "quantity",
          "Unidades recibidas",
          "number",
          left,
          1,
          left,
        );
        form(panel, "cancel", "Cancelar pendientes", { id: supply.id });
      }
      const count = section(
        "Recuento físico",
        row.physical === 0 && !row.incoming,
      );
      const adjustment = form(count, "count", "Guardar recuento");
      input(
        adjustment,
        "quantity",
        "Existencias físicas",
        "number",
        row.physical,
        row.reserved,
      );
      input(adjustment, "reason", "Motivo del ajuste", "text", "", 0, 140);
      const purchase = section(
        "Nueva compra a proveedor",
        Boolean(row.suggested && row.physical),
      );
      purchase.append(
        element(
          "p",
          "Registro interno. El proveedor no recibirá ningún aviso.",
        ),
      );
      const buy = form(purchase, "buy", "Registrar compra");
      input(buy, "supplier", "Proveedor", "text", "", 0, 90);
      input(
        buy,
        "quantity",
        "Unidades a pedir",
        "number",
        row.suggested || 1,
        1,
      );
      const cost = input(
        buy,
        "unitCost",
        "Coste unitario sin IVA (€)",
        "number",
        "",
        0.01,
        999999.99,
      );
      cost.step = "0.01";
      input(buy, "expected", "Entrega prevista", "date");
    }
    const config = section("Control de existencias", !row.tracked);
    config.append(
      element(
        "p",
        "Si las unidades disponibles más las que vienen de camino no superan el mínimo, MIGA propone comprar hasta alcanzar el objetivo.",
      ),
    );
    const settings = form(config, "configure", "Guardar configuración");
    const label = element("label", "Controlar existencias", "wide");
    const checkbox = element("input");
    Object.assign(checkbox, {
      type: "checkbox",
      name: "tracked",
      checked: row.tracked,
    });
    label.prepend(checkbox);
    settings.querySelector(".stock-actions").before(label);
    input(settings, "minimum", "Mínimo", "number", row.minimum);
    input(settings, "target", "Objetivo", "number", row.target, 1);
    const log = element("div", "Cargando movimientos…");
    log.id = "stock-log";
    body.append(log);
    if (history) timeline(history);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  return { clear, fetchRows, refresh, renderStock };
}
