"use strict";
const $ = (s) => document.querySelector(s);
const form = $("form");
const { cents, deliveryFee, paymentLabels, deliveryLabels } = catalog;
let mode,
  draft,
  busy = false;
async function api(path, data) {
  const res = await fetch(
    "/api/" + path,
    data
      ? {
          method: "POST",
          headers: { "X-Miga": "1", "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  const result = await res.json();
  if (!res.ok)
    throw Object.assign(new Error(result.error), { status: res.status });
  return result;
}
function message(error) {
  return error.status
    ? error.message
    : "No se pudo confirmar la operación. Comprueba la conexión y vuelve a intentarlo.";
}
function link(text, href) {
  const a = document.createElement("a");
  a.href = href;
  a.textContent = text;
  return a;
}
function action(text, fn, primary = false) {
  const b = document.createElement("button");
  b.textContent = text;
  b.classList.toggle("primary", primary);
  b.onclick = async () => {
    if (busy) return;
    busy = b.disabled = true;
    $("#error").textContent = "";
    try {
      await fn();
    } catch (error) {
      $("#error").textContent = message(error);
    } finally {
      busy = b.disabled = false;
    }
  };
  return b;
}
function summary({ items, shipping, method, total, vat, refunded = 0 }) {
  $("#lines").replaceChildren();
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "line";
    const details = document.createElement("div");
    details.textContent = item.name;
    const quantity = document.createElement("small");
    quantity.textContent = item.quantity + " × " + cents(item.unit);
    const price = document.createElement("strong");
    price.textContent = cents(item.quantity * item.unit);
    details.append(quantity);
    row.append(cart.image(item), details, price);
    $("#lines").append(row);
  }
  $("#subtotal").textContent = cents(total - shipping);
  $("#method").textContent =
    method === "pickup" ? "Recogida en Valencia" : "Envío peninsular";
  $("#shipping").textContent = shipping ? cents(shipping) : "Gratis";
  $("#total").textContent = cents(total);
  $("#tax").textContent = "IVA incluido · " + cents(vat);
  $("#refunded").hidden = !refunded;
  $("#refunded").textContent = "Importe reembolsado · " + cents(refunded);
}
function calculate() {
  const method = form.elements.method.value;
  const shipping = method === "shipping" ? deliveryFee : 0;
  $("#address").hidden = !shipping;
  for (const el of $("#address").querySelectorAll("input"))
    el.disabled = !shipping;
  const items = cart.lines(draft.items);
  const total = cart.subtotal(items) + shipping;
  summary({
    items,
    total,
    shipping,
    method,
    vat: Math.round((total * catalog.vatRate) / (100 + catalog.vatRate)),
  });
  $("#pay").textContent =
    (mode === "stripe" ? "Pagar con Stripe · " : "Continuar al simulador · ") +
    cents(total) +
    " ↗";
  return total;
}
function showOrder({ order, checkoutUrl }, key, notice = "") {
  const { id, provider, payment, delivery } = order;
  const demo = provider === "demo";
  cart.remember(id, key);
  if (payment !== "pending")
    cart.release(key, !["expired", "cancelled"].includes(payment));
  window.history.replaceState(null, "", "#" + id);
  $("#layout").hidden = $("#receipt").hidden = false;
  form.hidden = $("#history").hidden = true;
  $("h1").textContent = "Tu pedido.";
  summary(order);
  $("#provider").textContent = demo ? "Simulador local" : "Stripe · Pruebas";
  $("#reference").textContent =
    "MIGA-" + id + " · " + new Date(order.created).toLocaleString("es-ES");
  $("#payment").textContent = paymentLabels[payment];
  $("#delivery").textContent =
    payment === "paid" ? "Entrega · " + deliveryLabels[delivery] : "";
  $("#notice").textContent =
    notice || "Pedido de prueba. No se realizará ningún cobro ni envío real.";
  if (order.holdUntil)
    $("#notice").textContent +=
      " Reserva de almacén hasta el " +
      new Date(order.holdUntil).toLocaleString("es-ES") +
      ".";
  const buttons = $("#actions");
  buttons.replaceChildren();
  async function update(path, extra = {}, note) {
    const result = await api(path, { key, ...extra });
    showOrder(result, key, note);
  }
  if (payment === "pending") {
    if (demo && mode === "demo") {
      buttons.append(
        action(
          "Simular pago aprobado",
          () => update("order/simulate", { result: "paid" }),
          true,
        ),
        action("Simular rechazo", () =>
          update(
            "order/simulate",
            { result: "declined" },
            "Pago rechazado. Puedes volver a intentarlo o cancelar.",
          ),
        ),
      );
    } else if (checkoutUrl) {
      buttons.append(
        action(
          "Continuar en Stripe ↗",
          () => location.assign(checkoutUrl),
          true,
        ),
      );
    }
    if (provider === mode)
      buttons.append(action("Cancelar pedido", () => update("order/cancel")));
  }
  buttons.append(action("Actualizar estado", () => update("order")));
  if (["paid", "refunded", "partial"].includes(payment))
    buttons.append(action("Imprimir justificante", () => window.print()));
  if (["cancelled", "expired"].includes(payment) && cart.load().items.length)
    buttons.append(link("Volver al carrito", "/compra"));
}
function historyPage() {
  const history = $("#history");
  $("h1").textContent = "Mis pedidos.";
  history.hidden = false;
  const records = cart.history();
  const p = document.createElement("p");
  p.textContent = records.length
    ? "Últimos pedidos de prueba guardados en este navegador."
    : "Todavía no hay pedidos guardados en este navegador.";
  history.append(p);
  for (const row of records)
    history.append(
      link("MIGA-" + row.id + " · Consultar pedido ↗", "#" + row.id),
    );
  if (records.length)
    history.append(
      action("Olvidar enlaces en este navegador", () => {
        if (
          confirm(
            "Perderás el acceso a estos pedidos y se vaciará el carrito si está asociado a uno de ellos. Los pedidos pendientes seguirán abiertos en el CRM.",
          )
        ) {
          cart.forget();
          location.reload();
        }
      }),
    );
}
async function start() {
  const id = location.hash.slice(1);
  if (id === "historial") return historyPage();
  mode = (await api("payments")).mode;
  draft = cart.load();
  if (id) {
    const saved = cart.history().find((row) => row.id === id);
    const key = saved?.key || draft.key;
    const result = await api("order", { key });
    if (result.order.id !== id)
      throw Object.assign(
        new Error("Abre el pedido en el navegador de la compra."),
        { status: 404 },
      );
    return showOrder(result, key);
  }
  if (!draft.items.length || mode === "off") {
    $("#history").hidden = false;
    $("#history").append(
      mode === "off"
        ? "Las compras están desactivadas."
        : "Tu carrito está vacío.",
      link("Ver la colección ↗", "/"),
    );
    return;
  }
  // Recuperar una compra interrumpida antes de iniciar otro cobro para el mismo carrito.
  const result = await api("order", { key: draft.key, optional: true });
  if (result.order) return showOrder(result, draft.key);
  $("#layout").hidden = form.hidden = false;
  $("#mode").textContent =
    mode === "stripe" ? "Stripe · Pruebas" : "Simulador local";
  $("#gateway").textContent =
    mode === "stripe"
      ? "Stripe recibirá tu correo, la referencia y las líneas del pedido. Usa solo tarjetas de prueba en su página segura."
      : "El simulador permite aprobar o rechazar el pago sin introducir una tarjeta.";
  $("#fee").textContent = cents(deliveryFee);
  form.onchange = calculate;
  calculate();
}
form.onsubmit = async (event) => {
  event.preventDefault();
  if (busy) return;
  $("#form-error").textContent = "";
  if (cart.load().key !== draft.key) {
    $("#form-error").textContent =
      "El carrito ha cambiado. Recarga la página para revisar el importe.";
    return;
  }
  busy = $("#pay").disabled = true;
  try {
    const result = await api("checkout", {
      ...Object.fromEntries(new FormData(form)),
      consent: form.elements.consent.checked,
      key: draft.key,
      items: draft.items,
      expectedTotal: calculate(),
    });
    showOrder(result, draft.key);
    scrollTo(0, 0);
    if (result.checkoutUrl) location.assign(result.checkoutUrl);
  } catch (error) {
    $("#form-error").textContent = message(error);
  } finally {
    busy = $("#pay").disabled = false;
  }
};
window.addEventListener("hashchange", () => location.reload());
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
start().catch((error) => {
  $("#error").textContent =
    error.status === 404
      ? "Pedido no disponible. Usa el navegador con el que hiciste la compra."
      : message(error);
  $("#history").hidden = false;
  $("#history").append(action("Volver a consultar", () => location.reload()));
});
