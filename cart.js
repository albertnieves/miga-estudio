"use strict";
const cart = (() => {
  const storageKey = "miga.cart.v1",
    historyKey = "miga.orders.v1";
  const token = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
  const validKey = (k) => typeof k === "string" && /^[a-f0-9]{64}$/.test(k);
  function read(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  }
  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      throw new Error(
        "Permite el almacenamiento de este sitio para guardar el carrito y seguir tus pedidos.",
      );
    }
  }
  function load() {
    const saved = read(storageKey);
    if (
      !saved ||
      !validKey(saved.key) ||
      !Array.isArray(saved.items) ||
      !saved.items.every(
        (i) =>
          i &&
          catalog.pieces.some((p) => p.id === i.piece) &&
          Number.isInteger(i.fabric) &&
          catalog.fabrics[i.fabric] &&
          Number.isInteger(i.quantity) &&
          i.quantity > 0 &&
          i.quantity <= catalog.maxUnits,
      )
    )
      return { key: token(), items: [] };
    return saved;
  }
  const count = (items) => items.reduce((sum, i) => sum + i.quantity, 0);
  function update(piece, fabric, delta) {
    const { items } = load();
    const item = items.find((i) => i.piece === piece && i.fabric === fabric);
    if (item) item.quantity += delta;
    else if (delta > 0) items.push({ piece, fabric, quantity: delta });
    if (count(items) > catalog.maxUnits)
      throw new Error("Máximo de " + catalog.maxUnits + " piezas por pedido.");
    write(storageKey, {
      key: token(),
      items: items.filter((i) => i.quantity > 0),
    });
  }
  function lines(items) {
    return items.map((i) => {
      const p = catalog.pieces.find((p) => p.id === i.piece);
      return {
        ...i,
        unit: p.price * 100,
        name: [p.name, p.size, catalog.fabrics[i.fabric].name].join(" · "),
      };
    });
  }
  const subtotal = (items) =>
    items.reduce((sum, i) => sum + i.unit * i.quantity, 0);
  function image(item) {
    const img = document.createElement("img");
    img.src = "/" + item.piece + ".webp";
    img.alt = item.name;
    img.style.filter = catalog.fabrics[item.fabric].filter;
    return img;
  }
  function history() {
    const rows = read(historyKey);
    return Array.isArray(rows)
      ? rows.filter(
          (r) =>
            r &&
            validKey(r.key) &&
            typeof r.id === "string" &&
            /^[a-f0-9]{16}$/.test(r.id),
        )
      : [];
  }
  function remember(id, key) {
    write(
      historyKey,
      [{ id, key }, ...history().filter((row) => row.id !== id)].slice(0, 20),
    );
  }
  function release(key, empty) {
    const saved = load();
    if (saved.key === key)
      write(storageKey, { key: token(), items: empty ? [] : saved.items });
  }
  function forget() {
    const saved = load();
    if (history().some((row) => row.key === saved.key))
      release(saved.key, true);
    write(historyKey, []);
  }
  return {
    load,
    update,
    lines,
    count,
    subtotal,
    image,
    history,
    remember,
    release,
    forget,
  };
})();
