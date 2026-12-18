// Catálogo compartido por la tienda, el CRM y el servidor. Precios en euros.
const catalog = {
  pieces: [
    { id: 1, name: "Nube", size: "Butaca", width: 112, price: 890 },
    {
      id: 2,
      name: "Nube",
      size: "2 plazas",
      width: 188,
      price: 1490,
      ref: "1601975764022",
    },
    { id: 3, name: "Nube", size: "3 plazas", width: 264, price: 2090 },
    {
      id: 4,
      name: "Lino",
      size: "3 plazas",
      width: 216,
      price: 1290,
      ref: "1601561396775",
    },
    {
      id: 5,
      name: "Duna",
      size: "3 plazas",
      width: 228,
      price: 1390,
      ref: "11000037487693",
    },
  ],
  fabrics: [
    {
      code: "MAN",
      name: "Mandarina",
      hex: "#ef411a",
      filter: "none",
      background: "#d2c4fa",
    },
    {
      code: "AZU",
      name: "Azul Klein",
      hex: "#3047df",
      filter: "hue-rotate(222deg) brightness(1.3)",
      background: "#ffcfbc",
    },
    {
      code: "PIS",
      name: "Pistacho",
      hex: "#93ae40",
      filter: "hue-rotate(65deg) saturate(.62) brightness(1.4)",
      background: "#ffe9a8",
    },
    {
      code: "ROS",
      name: "Rosa chicle",
      hex: "#f17bab",
      filter: "hue-rotate(321deg) saturate(.74) brightness(1.5)",
      background: "#c7e6fb",
    },
    {
      code: "GRA",
      name: "Grafito",
      hex: "#383435",
      filter: "grayscale(1) brightness(.65)",
      background: "#e1dfd7",
    },
  ],
  sku: (piece, fabric) =>
    "M" + String(piece).padStart(2, "0") + "-" + catalog.fabrics[fabric].code,
  deliveryFee: 5900,
  vatRate: 21,
  maxUnits: 10,
  cents: (value) =>
    (value / 100).toLocaleString("de-DE", {
      minimumFractionDigits: value % 100 ? 2 : 0,
    }) + " €",
  paymentLabels: {
    pending: "Pendiente de pago",
    paid: "Pagado",
    cancelled: "Cancelado",
    expired: "Caducado",
    refunding: "Reembolso en curso",
    refunded: "Reembolsado",
    partial: "Reembolso parcial",
  },
  deliveryLabels: {
    new: "Por preparar",
    preparing: "En preparación",
    ready: "Listo para recoger",
    sent: "En camino",
    delivered: "Entregado",
  },
  nextStep: (status, method) =>
    ({
      new: "preparing",
      preparing: method === "pickup" ? "ready" : "sent",
      ready: "delivered",
      sent: "delivered",
    })[status],
  stages: ["Nueva", "En contacto", "Presupuestada", "Ganada", "Perdida"],
  money: (value) => value.toLocaleString("de-DE") + " €",
};
if (typeof module !== "undefined") module.exports = catalog;
