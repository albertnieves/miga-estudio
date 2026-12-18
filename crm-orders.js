// Se ejecuta en el panel privado y usa sus mismas sesiones y controles de acceso.
const orderPanel = (() => {
  function net(rows) {
    return catalog.cents(
      rows.reduce(
        (sum, o) =>
          sum +
          (["paid", "partial", "refunding"].includes(o.payment)
            ? o.total - o.refunded
            : 0),
        0,
      ),
    );
  }
  function matches(order, search) {
    const { name, email, phone } = order.buyer;
    return normalize(
      [
        name,
        email,
        phone,
        "MIGA-" + order.id,
        ...order.items.map((i) => i.name),
      ].join(" "),
    ).includes(search);
  }
  function card(order) {
    const row = element("button", null, "item order-item");
    const info = element("div");
    info.append(
      element("strong", order.buyer.name),
      element("small", order.buyer.email),
    );
    const details = element("div", "MIGA-" + order.id);
    details.append(
      element(
        "small",
        date(order.created) +
          " · " +
          (order.provider === "demo" ? "Simulador" : "Stripe Test"),
      ),
    );
    const label = element(
      "span",
      catalog.paymentLabels[order.payment],
      "tag " +
        (order.payment === "paid"
          ? "stage3"
          : order.payment === "pending"
            ? "stage2"
            : "stage4"),
    );
    row.append(
      info,
      details,
      label,
      element(
        "span",
        order.payment === "paid" ? catalog.deliveryLabels[order.delivery] : "—",
      ),
      element("strong", catalog.cents(order.total)),
      element("span", "↗", "go"),
    );
    row.onclick = () => open(order);
    return row;
  }
  function render(rows, search, results) {
    const filter = $("#payment-filter").value;
    const filtered = rows.filter(
      (o) => matches(o, search) && (!filter || o.payment === filter),
    );
    $("#sales").textContent =
      "Neto de pedidos de prueba · Stripe " +
      net(rows.filter((o) => o.provider === "stripe")) +
      " · Simulador " +
      net(rows.filter((o) => o.provider === "demo")) +
      " · " +
      filtered.length +
      (filtered.length === 1 ? " resultado" : " resultados");
    for (const order of filtered) results.append(card(order));
    if (!filtered.length)
      results.append(
        element(
          "p",
          rows.length
            ? "No hay pedidos con estos filtros."
            : "Las compras de prueba aparecerán aquí.",
          "empty",
        ),
      );
  }
  function open(order) {
    current = null;
    $("#related").hidden = editor.hidden = true;
    const panel = $("#order-card");
    panel.hidden = false;
    const { buyer, items, method, payment, delivery, history } = order;
    const address = buyer.address;
    panel.replaceChildren(
      element("p", "MIGA-" + order.id + " · " + dateTime(order.created)),
      element("strong", buyer.name),
      element("p", buyer.email + " · " + buyer.phone),
      element(
        "p",
        address
          ? [address.street, address.zip, address.city].join(" · ")
          : "Recogida en Valencia",
      ),
    );
    for (const item of items) {
      const line = element("div", null, "order-line");
      const image = element("img");
      image.alt = item.name;
      image.src = "/" + item.piece + ".webp";
      image.style.filter = catalog.fabrics[item.fabric].filter;
      line.append(
        image,
        element(
          "span",
          item.quantity + " × " + item.name + " · " + item.width + " cm",
        ),
        element("strong", catalog.cents(item.quantity * item.unit)),
      );
      panel.append(line);
    }
    panel.append(
      element(
        "p",
        "Transporte " +
          catalog.cents(order.shipping) +
          " · IVA incluido " +
          catalog.cents(order.vat),
      ),
      element("h3", "Total " + catalog.cents(order.total)),
      element(
        "p",
        catalog.paymentLabels[payment] +
          " · " +
          (order.provider === "demo" ? "Simulador" : "Stripe Test") +
          (payment === "paid" ? " · " + catalog.deliveryLabels[delivery] : ""),
      ),
    );
    if (order.refunded)
      panel.append(
        element("strong", "Reembolsado · " + catalog.cents(order.refunded)),
      );
    if (order.reserved) {
      panel.append(
        element(
          "p",
          "Reservadas en almacén · " +
            order.reserved +
            " uds." +
            (order.holdUntil
              ? " Hasta " + dateTime(order.holdUntil) + "."
              : "") +
            (payment === "partial"
              ? " Revisa la devolución parcial en Stripe antes de gestionar la salida."
              : ""),
        ),
      );
    }
    const actions = element("div", null, "order-actions");
    const alert = element("p");
    alert.setAttribute("role", "alert");
    panel.append(actions, alert);
    function control(text, action, question) {
      const button = element(
        "button",
        text,
        action === "advance" ? "primary" : "",
      );
      button.onclick = async () => {
        if (question && !confirm(question)) return;
        const buttons = actions.querySelectorAll("button");
        buttons.forEach((b) => (b.disabled = true));
        try {
          const next = await api("orders/" + order.id, "POST", {
            action,
            revision: order.revision,
          });
          if (modal.open && !panel.hidden && panel.contains(button)) open(next);
          await load();
        } catch (error) {
          if (alert.isConnected) alert.textContent = error.message;
          else $("#status").textContent = error.message;
        } finally {
          buttons.forEach((b) => (b.disabled = false));
        }
      };
      actions.append(button);
    }
    if (payment === "pending") {
      if (order.provider === "stripe") control("Consultar Stripe", "sync");
      control("Cancelar pedido", "cancel", "¿Cancelar este pedido pendiente?");
    }
    if (payment === "paid") {
      const next = catalog.nextStep(delivery, method);
      if (next)
        control("Pasar a «" + catalog.deliveryLabels[next] + "»", "advance");
      control(
        "Reembolsar todo",
        "refund",
        "¿Reembolsar " +
          catalog.cents(order.total) +
          " de este pedido de prueba?",
      );
    }
    if (payment === "refunding") control("Comprobar reembolso", "refund");
    panel.append(element("h3", "Historial"));
    for (const entry of history)
      panel.append(
        element("p", dateTime(entry.created) + " · " + entry.description),
      );
    show("Pedido");
  }
  return { net, card, matches, render };
})();
