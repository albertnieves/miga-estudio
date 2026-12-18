"use strict";
const $ = (selector) => document.querySelector(selector);
const { stages, pieces, fabrics, money } = catalog;
const editor = $("#editor"),
  fields = editor.elements,
  modal = $("dialog");
const tabs = ["list", "clients", "tasks"];
let view = "list",
  leads = [],
  current,
  requestKey;
const date = (value) =>
  new Date(value).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const dateTime = (value) =>
  new Date(value).toLocaleString("es-ES", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
const active = (l) => stages.indexOf(l.stage) < 3;
const product = (l) => pieces.find((p) => p.id === l.piece);
const summary = (l) =>
  l.piece
    ? [product(l).name, product(l).size, fabrics[l.fabric].name].join(" · ")
    : "Consulta general";
const euros = (cents) => money(cents / 100);
const total = (items) =>
  euros(items.reduce((sum, l) => sum + (l.amount || 0), 0));
const normalize = (str) =>
  str
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

function element(tag, text, style) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (style) node.className = style;
  return node;
}
function loginScreen() {
  leads = [];
  current = null;
  modal.close();
  editor.reset();
  for (const id of [
    "results",
    "related",
    "events",
    "original",
    "status",
    "open",
    "due",
    "pending",
    "won",
  ])
    $("#" + id).replaceChildren();
  $("#workspace").hidden = $("#logout").hidden = true;
  $("#login").hidden = false;
  $("#login input").focus();
}
async function api(url, method = "GET", data) {
  const response = await fetch("/api/" + url, {
    method,
    headers: { "X-Miga": "1", "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await response.json();
  if (response.status === 401 && url !== "login") loginScreen();
  if (!response.ok) throw new Error(result.error);
  return result;
}
async function load() {
  const rows = await api("leads");
  leads = rows;
  $("#login").hidden = true;
  $("#workspace").hidden = $("#logout").hidden = false;
  $("#status").textContent = "";
  render();
}
function refresh() {
  load().catch((error) => {
    if ($("#workspace").hidden) {
      loginScreen();
      $("#login [role=alert]").textContent = error.message;
    } else $("#status").textContent = "No se pudo actualizar. " + error.message;
  });
}
$("#login").onsubmit = async (e) => {
  e.preventDefault();
  const alert = $("#login [role=alert]");
  alert.textContent = "";
  try {
    await api("login", "POST", { password: $("#login input").value });
    $("#login").reset();
    await load();
  } catch (error) {
    alert.textContent = error.message;
  }
};
$("#logout").onclick = async () => {
  try {
    await api("logout", "POST", {});
    location.replace("/crm");
  } catch {
    $("#status").textContent =
      "No se pudo cerrar la sesión. Inténtalo de nuevo.";
  }
};
$("#refresh").onclick = refresh;
$("#new").onclick = () => edit(null);
$("#close").onclick = () => modal.close();
for (const tab of tabs)
  $("#" + tab).onclick = () => {
    view = tab;
    for (const id of tabs)
      $("#" + id).setAttribute("aria-pressed", id === view);
    $("#stage").hidden = view !== "list";
    $("#dates").hidden = view !== "tasks";
    $("#search").value = $("#stage").value = $("#dates").value = "";
    render();
  };
for (const s of stages) {
  $("#stage").add(new Option(s, s));
  fields.stage.add(new Option(s, s));
}
for (const p of pieces)
  fields.piece.add(new Option(p.name + " · " + p.size, p.id));
fabrics.forEach((f, i) => fields.fabric.add(new Option(f.name, i)));
for (const id of ["stage", "search", "dates"]) $("#" + id).oninput = render;
function card(l, group) {
  const row = element("button", null, "item");
  const info = element("div");
  info.append(element("strong", l.name), element("small", l.email));
  row.append(info);
  if (group) {
    row.append(
      element("span", l.phone || "Sin teléfono"),
      element(
        "span",
        group.length === 1 ? "1 solicitud" : group.length + " solicitudes",
      ),
      element(
        "span",
        "Ganadas · " + total(group.filter((item) => item.stage === "Ganada")),
      ),
    );
    row.onclick = () => client(group);
  } else {
    const detail = element("div", summary(l));
    detail.append(
      element(
        "small",
        l.source + " · " + date(l.created) + (l.owner ? " · " + l.owner : ""),
      ),
    );
    const stage = element(
      "span",
      l.stage,
      "tag stage" + stages.indexOf(l.stage),
    );
    const follow = element(
      "span",
      l.followUp ? date(l.followUp + "T12:00") : "Sin seguimiento",
      l.followUp && l.followUp <= today() ? "late" : "",
    );
    row.append(
      detail,
      stage,
      follow,
      element("strong", l.amount === null ? "—" : euros(l.amount)),
    );
    row.onclick = () => edit(l);
  }
  row.append(element("span", "↗", "go"));
  return row;
}
function render() {
  const open = leads.filter(active),
    day = today();
  $("#open").textContent = open.length;
  $("#due").textContent = open.filter(
    (l) => l.followUp && l.followUp <= day,
  ).length;
  $("#pending").textContent = total(open);
  $("#won").textContent = total(leads.filter((l) => l.stage === "Ganada"));
  const search = normalize($("#search").value.trim());
  const matches = (l) =>
    normalize(
      [l.name, l.email, l.phone, l.owner, summary(l), l.message].join(" "),
    ).includes(search);
  const results = $("#results");
  results.replaceChildren();
  results.className = view;
  if (view === "clients") {
    const groups = Map.groupBy(leads, (l) => l.email);
    for (const group of groups.values())
      if (group.some(matches)) results.append(card(group[0], group));
  } else {
    let rows = leads.filter(
      (l) =>
        matches(l) && (!$("#stage").value || l.stage === $("#stage").value),
    );
    if (view === "tasks") {
      const when = $("#dates").value;
      rows = rows
        .filter(
          (l) =>
            l.followUp &&
            (!when || (when === "due" ? l.followUp <= day : l.followUp > day)),
        )
        .sort((a, b) => a.followUp.localeCompare(b.followUp));
    }
    for (const row of rows) results.append(card(row));
  }
  if (!results.childElementCount) {
    const empty = element("div", null, "empty");
    const logo = element("img");
    logo.src = "/miga.svg";
    logo.alt = "";
    empty.append(
      logo,
      element("h2", leads.length ? "Sin resultados" : "Todo al día"),
      element(
        "p",
        !leads.length
          ? "Aquí aparecerán las solicitudes de la tienda y las que registres en el estudio."
          : view === "tasks"
            ? "No hay seguimientos para esta selección."
            : "Prueba con otros filtros.",
      ),
    );
    results.append(empty);
  }
}
function show(title) {
  $("#heading").textContent = title;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function client(group) {
  const panel = $("#related");
  editor.hidden = true;
  panel.hidden = false;
  panel.replaceChildren(element("p", group[0].email));
  for (const item of group) panel.append(card(item));
  show(group[0].name);
}
function controls() {
  fields.fabric.disabled = !fields.piece.value;
  fields.followUp.disabled = stages.indexOf(fields.stage.value) >= 3;
  fields.amount.required = ["Presupuestada", "Ganada"].includes(
    fields.stage.value,
  );
}
fields.piece.onchange = controls;
fields.stage.onchange = controls;
function edit(l) {
  current = l;
  $("#proposal").hidden = !(l?.piece && l.amount > 0);
  requestKey = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
  $("#related").hidden = true;
  editor.hidden = false;
  editor.reset();
  $("#editor [role=alert]").textContent = "";
  for (const el of document.querySelectorAll(".creation")) el.hidden = !!l;
  $("#delete").hidden = $("#note").hidden = !l;
  $("#save").textContent = l ? "Guardar cambios" : "Crear solicitud";
  const original = $("#original"),
    events = $("#events");
  original.replaceChildren();
  events.replaceChildren();
  if (l) {
    for (const key of ["name", "email", "phone", "stage", "owner", "followUp"])
      fields[key].value = l[key];
    fields.amount.value = l.amount === null ? "" : l.amount / 100;
    const info = element("div");
    info.append(
      element("strong", summary(l)),
      element("small", l.source + " · " + dateTime(l.created)),
    );
    if (l.piece) {
      const img = element("img");
      img.alt = summary(l);
      img.src = "/" + l.piece + ".webp";
      img.style.filter = fabrics[l.fabric].filter;
      original.append(img);
      info.append(
        element(
          "small",
          product(l).width + " cm · Orientativo " + euros(l.estimate),
        ),
      );
    }
    original.append(info);
    if (l.message) original.append(element("p", l.message));
    const email = element("a", "Escribir al cliente ↗");
    email.href = "mailto:" + encodeURIComponent(l.email).replace("%40", "@");
    original.append(email);
    if (l.phone) {
      const tel = element("a", "Llamar ↗");
      tel.href = "tel:" + l.phone.replace(/[^+0-9]/g, "");
      original.append(tel);
    }
    historyFor(l);
  }
  controls();
  show(l ? "Solicitud #" + l.id : "Nueva solicitud");
}
async function historyFor(l) {
  const events = $("#events");
  try {
    const items = await api("leads/" + l.id);
    if (current !== l) return;
    if (items.length) events.replaceChildren(element("h3", "Historial"));
    for (const item of items) {
      const entry = element("div");
      entry.append(
        element("small", dateTime(item.created)),
        element("strong", item.description),
      );
      if (item.note) entry.append(element("p", item.note));
      events.append(entry);
    }
  } catch {
    if (current === l) events.textContent = "No se pudo cargar el historial.";
  }
}
async function persist(remove = false) {
  const l = current,
    data = Object.fromEntries(new FormData(editor));
  data.amount = data.amount ? Math.round(Number(data.amount) * 100) : null;
  data.followUp ||= "";
  data.key = requestKey;
  data.piece = Number(data.piece) || null;
  data.fabric = data.piece ? Number(data.fabric) : null;
  data.revision = l?.revision;
  $("#save").disabled = $("#delete").disabled = true;
  try {
    await api(
      l ? "leads/" + l.id : "leads",
      remove ? "DELETE" : l ? "PATCH" : "POST",
      data,
    );
    if (current === l) modal.close();
    await load();
    $("#status").textContent = remove
      ? "Ficha eliminada."
      : "Solicitud guardada.";
  } catch (error) {
    const alert = modal.open ? $("#editor [role=alert]") : $("#status");
    alert.textContent = error.message;
  } finally {
    $("#save").disabled = $("#delete").disabled = false;
  }
}
editor.onsubmit = (e) => {
  e.preventDefault();
  persist();
};
$("#delete").onclick = () => {
  if (
    current &&
    confirm(
      "¿Eliminar esta solicitud y todo su historial? No podrás recuperarlos.",
    )
  )
    persist(true);
};
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
refresh();

$("#proposal").onclick = () => {
  const l = current;
  $("#reference").textContent = "Ref. MIGA-" + l.id + " · " + date(new Date());
  $("#customer").textContent = l.name;
  $("#address").textContent = l.email;
  $("#photo").src = "/" + l.piece + ".webp";
  $("#photo").style.filter = fabrics[l.fabric].filter;
  $("#design").textContent = summary(l);
  $("#dimensions").textContent =
    "Bouclé · " + product(l).width + " × 98 × 74 cm";
  $("#total").textContent = euros(l.amount);
  modal.classList.add("printing");
  window.print();
  modal.classList.remove("printing");
};
