"use strict";
const $ = (selector) => document.querySelector(selector);
const all = (selector) => document.querySelectorAll(selector);
const { pieces, fabrics, money } = catalog;
const box = $("dialog");
const root = document.documentElement;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const models = [2, 4, 5];
const defaults = [0, 2, 1];
let n = 2,
  c = 0,
  saved = null;
const piece = (id) => pieces.find((item) => item.id === id);
const model = () => models.indexOf(n <= 3 ? 2 : n);
const button = (text, action) => {
  const b = document.createElement("button");
  b.textContent = text;
  b.onclick = action;
  return b;
};

$("#star").setAttribute(
  "d",
  Array.from({ length: 36 }, (_, i) => {
    const a = (i * Math.PI) / 18,
      r = i % 2 ? 59 : 70;
    return (
      (i ? "L" : "M") + (70 + r * Math.cos(a)) + " " + (70 + r * Math.sin(a))
    );
  }).join("") + "Z",
);

for (const dots of all(".dots")) {
  fabrics.forEach(({ name, hex }, i) => {
    const b = button("", () => {
      c = i;
      render();
    });
    b.style.setProperty("--c", hex);
    b.setAttribute("aria-label", name);
    b.title = name;
    dots.append(b);
  });
}
function select(id, color) {
  n = id;
  c = color;
  render();
  if (!reduce.matches)
    $("#piece").animate(
      [
        { opacity: 0, transform: "translateY(12px) scale(.96)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 420, easing: "ease-out" },
    );
}
models.forEach((id, i) => {
  const product = piece(id);
  const card = button("", () => {
    select(id, defaults[i]);
    location.hash = "inicio";
    scrollTo(0, 0);
  });
  const color = fabrics[defaults[i]];
  const thumb = button("", () => select(id, c));
  thumb.innerHTML = `<img src="${id}.webp" alt="${product.name}">`;
  $("#thumbs").append(thumb);
  const description = [
    "Brazos redondos y respaldo envolvente.",
    "Líneas rectas y bolsillo lateral.",
    "Asiento bajo y dos cojines sueltos.",
  ][i];
  card.style.setProperty("--card", color.background);
  card.innerHTML = `<img loading="lazy" src="${id}.webp" alt="" style="filter:${color.filter}">
    <div class="row"><strong>${product.name} ↗</strong>${money(product.price)}</div>
    <small>${product.size} · ${product.width} cm</small><p>${description}</p>`;
  $("#cards").append(card);
});
$("#inspiration").onclick = () => select(2, 0);
for (const p of pieces) {
  $("#variants").append(
    button(p.id === 1 ? "Butaca" : p.id < 4 ? "Nube " + p.id : p.name, () =>
      select(p.id, c),
    ),
  );
}
$("#cm").oninput = plan;
function plan() {
  const wall = Number($("#cm").value),
    w = piece(n).width,
    max = Math.max(w, wall, 205);
  $("#lengthText").textContent = wall + " cm";
  $("#cm").setAttribute("aria-valuetext", wall + " centímetros");
  $("#wall").style.width = (100 * wall) / max + "%";
  $("#top").style.width = (100 * w) / max + "%";
  $("#top").style.aspectRatio = w + "/98";
  $("#top").style.setProperty("--fabric", fabrics[c].hex);
  $("#top").innerHTML = "<i></i>".repeat(Math.min(n, 3));
  $("#result").textContent =
    w +
    " cm · " +
    (wall < w
      ? "Faltan " + (w - wall) + " cm"
      : wall === w
        ? "Ajuste exacto, sin margen"
        : ((wall - w) / 2).toLocaleString("es-ES") + " cm libres a cada lado");
  all("#variants button").forEach((b, i) =>
    b.setAttribute("aria-pressed", i + 1 === n),
  );
}
let availability = new Map();
function stockLabel() {
  const soldOut = availability.get(catalog.sku(n, c)) === 0;
  $("#add span").textContent = soldOut ? "Agotado" : "Añadir al carrito";
  $("#add").disabled = soldOut;
}
async function refreshStock() {
  try {
    const response = await fetch("/api/availability");
    if (!response.ok) return;
    const rows = await response.json();
    availability = new Map(rows.map((row) => [row.sku, row.available]));
    stockLabel();
    showCart();
  } catch {
    /* El servidor vuelve a validar el carrito en la compra. */
  }
}
window.addEventListener("pageshow", refreshStock);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshStock();
});
function render() {
  stockLabel();
  const p = piece(n),
    f = fabrics[c];
  $("h1").textContent = p.name;
  all("#thumbs button").forEach((b, i) =>
    b.setAttribute("aria-pressed", i === model()),
  );
  root.style.setProperty("--tone", f.filter);
  root.style.setProperty("--bg", f.background);
  const widths = matchMedia("(max-width:940px), (max-aspect-ratio:6/5)").matches
    ? [0, 63, 88, 96, 92, 92]
    : [0, 50, 72, 88, 79, 79];
  root.style.setProperty("--w", widths[n] + "%");
  root.style.setProperty(
    "--ratio",
    [0, 1471 / 1018, 1713 / 880, 1899 / 772, 1774 / 825, 1751 / 897][n],
  );
  $("#piece").src = n + ".webp";
  $("#piece").alt = p.name + " · " + p.size + " · " + f.name;
  $("#color").textContent = f.name;
  $("#texture figcaption").textContent = "Bouclé · " + f.name;
  $("#widthLabel").textContent = p.width + " cm";
  $("#price").textContent = money(p.price);
  $("#measure").textContent =
    p.name +
    " · " +
    p.size +
    ". " +
    p.width +
    " cm de ancho × 98 cm de fondo × 74 cm de alto. Asiento a 42 cm del suelo.";
  const options = $("#options");
  if (n <= 3) {
    if (!options.querySelector("button"))
      options.replaceChildren(
        ...pieces
          .slice(0, 3)
          .map((item) => button(item.size, () => select(item.id, c))),
      );
    all("#options button").forEach((b, i) =>
      b.setAttribute("aria-pressed", i + 1 === n),
    );
  } else {
    options.innerHTML = `<a href="#fit">${p.size} · Comprobar medidas ↓</a>`;
  }
  all(".dots").forEach((dots) =>
    [...dots.children].forEach((b, i) =>
      b.setAttribute("aria-pressed", i === c),
    ),
  );
  plan();
}
function move(direction) {
  select(models[(model() + direction + models.length) % models.length], c);
}
$("#prev").onclick = () => move(-1);
$("#next").onclick = () => move(1);
let touch;
$("#inicio").addEventListener(
  "touchstart",
  (e) => {
    touch = e.touches[0];
  },
  { passive: true },
);
$("#inicio").addEventListener("touchend", (e) => {
  if (!touch) return;
  const t = e.changedTouches[0],
    dx = t.clientX - touch.clientX;
  if (
    Math.abs(dx) > 55 &&
    Math.abs(dx) > 2 * Math.abs(t.clientY - touch.clientY)
  )
    move(dx < 0 ? 1 : -1);
  touch = null;
});
function menu(open) {
  $("#nav").classList.toggle("open", open);
  $("#menu").setAttribute("aria-expanded", open);
}
$("#menu").onclick = () => menu(!$("#nav").classList.contains("open"));
document.addEventListener("click", (e) => {
  if (!e.target.closest("#menu")) menu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#nav").classList.contains("open")) {
    menu(false);
    $("#menu").focus();
  }
});
document.addEventListener("focusin", (e) => {
  if (!e.target.closest("#menu, #nav")) menu(false);
});

function save(value) {
  saved = value;
  $("#count").textContent = value ? 1 : 0;
  try {
    localStorage.miga = JSON.stringify(value);
  } catch {}
}
function exportRequest(i, j) {
  const p = piece(i),
    a = document.createElement("a");
  const content = {
    ref: p.ref,
    color: j,
    model: p.name,
    width: p.width,
    price: p.price,
  };
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(content, null, 2)], { type: "application/json" }),
  );
  a.download = "Miga-" + p.name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function show() {
  if (!box.open) box.showModal();
  box.scrollTop = 0;
}
$("#close").onclick = () => box.close();
$("#bag").onclick = () => {
  if (saved) return request(saved);
  $("#body").innerHTML =
    '<h2 id="modal-title">Tu selección está vacía</h2><p>Guarda la pieza que estás viendo para pedir presupuesto o imprimir su ficha.</p>';
  const add = button("Guardar mi " + piece(n).name, () => $("#quote").click());
  add.className = "pill black";
  $("#body").append(add);
  show();
};
$("#quote").onclick = () => {
  save([n, c]);
  request(saved);
};
$("#ask").onclick = () => request(null);
function request(selection) {
  const [i, j] = selection || [null, null];
  const p = piece(i),
    panel = $("#body");
  panel.innerHTML = p
    ? `
    <h2 id="modal-title">Tu ${p.name}</h2>
    <img src="${i}.webp" style="filter:${fabrics[j].filter}" alt="${p.name}">
    <div class="row"><b>${p.size} · ${fabrics[j].name}</b><button class="link" id="edit">Editar ↗</button></div>
    Bouclé · ${p.width} × 98 × 74 cm
    <div class="row">Total con IVA <strong>${money(p.price)}</strong></div>
    <small>Precio orientativo. Plazo y transporte por confirmar. Pedir presupuesto no implica ningún pago.</small>
    <div class="row"><button id="print" class="link">Imprimir o guardar PDF ↓</button><button class="link" id="download">Descargar ficha JSON ↓</button></div>`
    : '<h2 id="modal-title">Escribe al estudio</h2><p>Déjanos tu consulta y un correo de contacto.</p>';
  const content = document.importNode($("#request-form").content, true);
  const form = content.querySelector("form");
  form.elements.message.required = !p;
  if (p)
    form.elements.message.parentElement.firstChild.textContent =
      "Mensaje (opcional)";
  panel.append(content);
  if (p) {
    $("#edit").onclick = () => {
      select(i, j);
      box.close();
      location.hash = "inicio";
      scrollTo(0, 0);
    };
    $("#print").onclick = () => window.print();
    $("#download").onclick = () => exportRequest(i, j);
    const remove = button("Eliminar pieza", () => {
      save(null);
      box.close();
    });
    remove.id = "remove";
    panel.append(remove);
  }
  const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
  form.onsubmit = async (e) => {
    e.preventDefault();
    const send = form.querySelector("button"),
      alert = form.querySelector("[role=alert]");
    send.disabled = true;
    alert.textContent = "Enviando…";
    try {
      const response = await fetch("api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Miga": "1" },
        body: JSON.stringify({
          ...Object.fromEntries(new FormData(form)),
          consent: form.elements.consent.checked,
          key,
          piece: i,
          fabric: j,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        alert.textContent = result.error || "No se pudo enviar la solicitud.";
        return;
      }
      if (!form.isConnected) return;
      panel.innerHTML =
        '<h2 id="modal-title" role="status">¡Solicitud recibida!</h2><p>La solicitud se ha guardado en el CRM local. Esta demo no envía correos.</p>';
      const close = button("Volver a la tienda", () => box.close());
      close.className = "pill black";
      panel.append(close);
      close.focus();
    } catch {
      alert.textContent =
        "No se ha podido confirmar el envío. Comprueba la conexión con el estudio e inténtalo de nuevo.";
    } finally {
      send.disabled = false;
    }
  };
  show();
}
try {
  const v = JSON.parse(localStorage.miga);
  if (
    Array.isArray(v) &&
    v.length === 2 &&
    v.every(Number.isInteger) &&
    piece(v[0]) &&
    fabrics[v[1]]
  ) {
    save(v);
    [n, c] = v;
  }
} catch {}
render();
window.onresize = render;
window.onscroll = () => {
  if (reduce.matches) return;
  const y = Math.min(scrollY, innerHeight);
  root.style.setProperty("--shift", y * 0.22 + "px");
  root.style.setProperty("--lift", -y * 0.12 + "px");
};

const drawer = $("#drawer");
function showCart() {
  const items = cart.lines(cart.load().items);
  $("#units").textContent = cart.count(items);
  $("#cart-items").replaceChildren();
  $("#drawer [role=alert]").textContent = "";
  $("#continue").hidden = $("#cart-amount").hidden = !items.length;
  if (!items.length)
    $("#cart-items").textContent = "Aún no has añadido ninguna pieza.";
  for (const item of items) {
    const line = document.createElement("div");
    line.className = "cart-item";
    const info = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = item.name;
    const price = document.createElement("small");
    price.textContent = catalog.cents(item.quantity * item.unit);
    const available = availability.get(catalog.sku(item.piece, item.fabric));
    if (available !== undefined)
      price.textContent +=
        " · " + available + (available === 1 ? " disponible" : " disponibles");
    const counter = document.createElement("div");
    counter.className = "counter";
    const control = (text, delta, label) => {
      const b = button(text, () => changeCart(item.piece, item.fabric, delta));
      b.setAttribute("aria-label", label + " " + item.name);
      return b;
    };
    const remove = control("Quitar", -item.quantity, "Quitar");
    remove.className = "link";
    const less = control("−", -1, "Reducir cantidad de");
    less.disabled = item.quantity === 1;
    const more = control("+", 1, "Aumentar cantidad de");
    more.disabled = available !== undefined && item.quantity >= available;
    counter.append(less, String(item.quantity), more, remove);
    info.append(title, price, counter);
    line.append(cart.image(item), info);
    $("#cart-items").append(line);
  }
  $("#cart-amount strong").textContent = catalog.cents(cart.subtotal(items));
}
function changeCart(piece, fabric, delta) {
  try {
    const available = availability.get(catalog.sku(piece, fabric));
    if (delta > 0 && available !== undefined) {
      const inCart = cart
        .load()
        .items.find((item) => item.piece === piece && item.fabric === fabric);
      if ((inCart?.quantity ?? 0) + delta > available)
        throw new Error(
          "Ya has añadido todas las unidades disponibles de esta pieza.",
        );
    }
    cart.update(piece, fabric, delta);
    showCart();
  } catch (error) {
    $("#drawer [role=alert]").textContent = error.message;
  }
}
$("#add").onclick = () => {
  changeCart(n, c, 1);
  drawer.showModal();
};
$("#basket").onclick = () => {
  showCart();
  drawer.showModal();
};
$("#close-cart").onclick = $("#back-shop").onclick = () => drawer.close();
window.addEventListener("storage", showCart);
window.addEventListener("pageshow", () => {
  drawer.close();
  showCart();
});
showCart();
