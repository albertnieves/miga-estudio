const { test: base, expect } = require("@playwright/test");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { createApp } = require("../server");

// Cada prueba usa una tienda y una base efímeras, aisladas de npm start.
const test = base.extend({
  payments: [undefined, { option: true }],
  shop: async ({ page, payments }, use) => {
    const password = randomUUID();
    const app = createApp({ database: ":memory:", password, payments });
    app.listen(0, "127.0.0.1");
    await once(app, "listening");
    const url = "http://127.0.0.1:" + app.address().port;
    if (payments) payments.origin = url;
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await use({
        url,
        login: async () => {
          await page.goto(url + "/crm");
          await page.getByLabel("Clave de acceso").fill(password);
          await page.getByRole("button", { name: "Entrar" }).click();
          await expect(page.locator("#workspace")).toBeVisible();
        },
      });
      expect(errors).toEqual([]);
    } finally {
      await new Promise((resolve) => {
        app.close(resolve);
        app.closeAllConnections();
      });
    }
  },
});

test("Del configurador móvil al PDF y al cierre de la oportunidad", async ({
  page,
  shop,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(shop.url);
  await page.locator("#cm").fill("260");
  await expect(page.locator("#result")).toContainText("36 cm libres");
  await page.locator("#variants").getByText("Nube 3").click();
  await expect(page.locator("#result")).toContainText("Faltan 4 cm");
  await page.locator("#thumbs").getByRole("button", { name: "Lino" }).click();
  await page
    .locator("#inicio")
    .getByRole("button", { name: "Pistacho" })
    .click();
  await page.locator("#quote").click();
  await page.getByLabel("Nombre").fill("Julia Prueba");
  await page.getByLabel("Correo electrónico").fill("julia@example.test");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Enviar solicitud" }).click();
  await expect(page.locator("#modal-title")).toContainText("recibida");
  await page.reload();
  await expect(page.locator("#color")).toHaveText("Pistacho");
  await expect(page.locator("h1")).toHaveText("Lino");

  await page.setViewportSize({ width: 1280, height: 800 });
  await shop.login();
  await page.locator("#results").getByText("Julia Prueba").click();
  await expect(page.locator("#original")).toContainText("Pistacho");
  await page
    .locator("#editor select[name=stage]")
    .selectOption("Presupuestada");
  const amount = page.getByLabel("Presupuesto (€)");
  await amount.fill("0");
  expect(await amount.evaluate((input) => input.validity.rangeUnderflow)).toBe(
    true,
  );
  await amount.fill("1250.45");
  await page.getByLabel("Próximo seguimiento").fill("2028-04-04");
  await page.getByLabel("Añadir nota interna").fill("Nota reservada");
  await page.locator("#save").click();
  await expect(page.locator("#pending")).toHaveText("1.250,45 €");
  await page.locator("#tasks").click();
  await page.locator("#results .item").click();
  await expect(page.locator("#events")).toContainText("Nota reservada");
  await page.emulateMedia({ media: "print" });
  // Captura lo que quedaría visible al iniciar la impresión, sin abrir el diálogo del sistema.
  const text = await page.evaluate(() => {
    let printed;
    window.print = () => {
      printed = document.body.innerText;
    };
    document.querySelector("#proposal").click();
    return printed;
  });
  expect(text).toContain("1.250,45 €");
  expect(text).toContain("Julia Prueba");
  expect(text).not.toContain("Nota reservada");
  await page.emulateMedia({ media: "screen" });
  await page.locator("#editor select[name=stage]").selectOption("Ganada");
  await page.locator("#save").click();
  await expect(page.locator("#won")).toHaveText("1.250,45 €");
  await expect(page.locator("#results .item")).toHaveCount(0);
});

test("Cerrar sesión bloquea las fichas abiertas en otra pestaña", async ({
  page,
  shop,
  context,
}) => {
  await shop.login();
  await page.locator("#new").click();
  await page.getByLabel("Nombre").fill("Prueba privada");
  await page.getByLabel("Correo electrónico").fill("privado@example.test");
  await page.locator("#save").click();
  await expect(page.locator("#results .item")).toHaveCount(1);
  const second = await context.newPage();
  await second.goto(shop.url + "/crm");
  await second.locator("#results .item").click();
  await expect(second.getByRole("dialog", { name: /Solicitud/ })).toBeVisible();
  const warehouse = await context.newPage();
  await warehouse.goto(shop.url + "/crm");
  await warehouse.locator("#inventory").click();
  await warehouse.locator("button.stock-row").first().click();
  await expect(warehouse.locator("#stock-dialog")).toBeVisible();
  await page.locator("#logout").click();
  await expect(second.locator("#login")).toBeVisible();
  await expect(second.locator("dialog[open]")).toHaveCount(0);
  await expect(warehouse.locator("#login")).toBeVisible();
  await expect(warehouse.locator("dialog[open]")).toHaveCount(0);
  await expect(warehouse.locator("#stock-body")).toBeEmpty();
  await expect(warehouse.locator("#results")).toBeEmpty();
  await expect(second.locator("#results")).toBeEmpty();
});

test("El menú móvil se puede recorrer con el teclado", async ({
  page,
  shop,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(shop.url);
  await page.locator("#menu").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.locator("nav a").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#menu")).toBeFocused();
  await expect(page.locator("nav")).toBeHidden();
});

test("Al caducar la sesión se oculta el panel sin pedir otra página", async ({
  page,
  shop,
}) => {
  await page.clock.install();
  await shop.login();
  await page.clock.fastForward(8 * 60 * 60 * 1000);
  await expect(page.locator("#login")).toBeVisible();
  await expect(page.locator("#workspace")).toBeHidden();
});

test("El formulario conserva los datos si falla la red y permite reintentar", async ({
  page,
  shop,
}) => {
  await page.goto(shop.url);
  await page.locator("#ask").click();
  await page.getByLabel("Nombre").fill("Cliente de prueba");
  await page.getByLabel("Correo electrónico").fill("cliente@example.test");
  await page.getByLabel("Mensaje").fill("¿Cuánto mide el asiento?");
  await page.getByRole("checkbox").check();
  await page.route(
    "**/api/requests",
    async (route) => {
      // El servidor registra la petición, pero se pierde la primera respuesta.
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  const send = page.getByRole("button", { name: "Enviar solicitud" });
  await send.click();
  await expect(page.getByRole("alert")).toContainText("confirmar el envío");
  await expect(page.getByLabel("Mensaje")).toHaveValue(
    "¿Cuánto mide el asiento?",
  );
  await send.click();
  await expect(page.locator("#modal-title")).toContainText("recibida");
  await shop.login();
  await expect(page.locator("#results .item")).toHaveCount(1);
});

test("Los controles del configurador caben sin solaparse en móvil, tableta y escritorio", async ({
  page,
  shop,
}) => {
  await page.goto(shop.url);
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [600, 700],
    [768, 1024],
    [940, 680],
    [941, 700],
    [1024, 1366],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    const conflicts = await page.evaluate(() => {
      const keys = [
        ".logo",
        "nav",
        "#basket",
        "#menu",
        ".stamp",
        "#prev",
        "#next",
        "#thumbs",
        ".controls > div:first-child",
        ".sizes",
        ".purchase",
      ];
      const boxes = keys.map((key) =>
        document.querySelector(key).getBoundingClientRect(),
      );
      const problems = [];
      if (document.documentElement.scrollWidth > innerWidth)
        problems.push("desbordamiento");
      boxes.forEach((a, i) => {
        if (!a.width) return;
        for (let j = i + 1; j < boxes.length; j++) {
          const b = boxes[j];
          if (
            b.width &&
            a.right > b.left &&
            a.left < b.right &&
            a.bottom > b.top &&
            a.top < b.bottom
          )
            problems.push(keys[i] + " / " + keys[j]);
        }
      });
      return problems;
    });
    expect(conflicts, "Ancho de " + width + " px").toEqual([]);
  }
});

test("Carrito, entrega, pago, preparación, envío y reembolso", async ({
  page,
  shop,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(shop.url);
  await page.locator("#add").click();
  await page.getByRole("button", { name: /Aumentar cantidad/ }).click();
  await page.locator("#back-shop").click();
  await page.locator("#next").click();
  await page.locator("#add").click();
  await expect(page.locator("#units")).toHaveText("3");
  await page.reload();
  await page.locator("#basket").click();
  await expect(page.locator("#cart-amount strong")).toHaveText("4.270 €");
  await page.locator("#continue").click();
  await expect(page.locator("#mode")).toHaveText("Simulador local");
  await page.getByLabel("Nombre y apellidos").fill("Cliente Ficticio");
  await page.getByLabel("Correo electrónico").fill("cliente@example.test");
  await page.getByLabel("Teléfono").fill("+34 600 000 000");
  await page.getByText("Envío peninsular").first().click();
  await expect(page.locator("#total")).toHaveText("4.329 €");
  await page.getByLabel("Dirección y piso").fill("Calle de ejemplo, 7");
  await page.getByLabel("Localidad").fill("Valencia");
  await page.getByLabel("Código postal").fill("46001");
  await page.getByRole("checkbox").check();
  await page.locator("#pay").click();
  await expect(page.locator("#payment")).toHaveText("Pendiente de pago");
  await page.getByText("Simular rechazo").click();
  await expect(page.locator("#notice")).toContainText("rechazado");
  await page.getByText("Simular pago aprobado").click();
  await expect(page.locator("#payment")).toHaveText("Pagado");
  const receipt = page.url();
  await page.goto(shop.url);
  await expect(page.locator("#units")).toHaveText("0");
  await shop.login();
  await page.locator("#clients").click();
  await expect(page.locator("#results")).toContainText("cliente@example.test");
  await page.locator("#orders").click();
  await expect(page.locator("#sales")).toContainText("4.329 €");
  await page.locator("#results .order-item").click();
  await expect(page.locator("#order-card")).toContainText("46001");
  for (const name of ["En preparación", "En camino", "Entregado"]) {
    await page.getByRole("button", { name: "Pasar a «" + name + "»" }).click();
  }
  await expect(page.locator("#order-card")).toContainText(
    "Pagado · Simulador · Entregado",
  );
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByText("Reembolsar todo").click();
  await expect(page.locator("#order-card")).toContainText(
    "Reembolsado · Simulador",
  );
  await page.goto(receipt);
  await expect(page.locator("#payment")).toHaveText("Reembolsado");
  await expect(page.locator("#refunded")).toContainText("4.329 €");
  await page.getByText("Mis pedidos").click();
  await expect(page.locator("#history a")).toHaveCount(1);
});

async function pickup(page, shop) {
  await page.goto(shop.url);
  await page.locator("#add").click();
  await page.locator("#continue").click();
  await page.getByLabel("Nombre y apellidos").fill("Cliente Ficticio");
  await page.getByLabel("Correo electrónico").fill("cliente@example.test");
  await page.getByLabel("Teléfono").fill("600000000");
  await page.getByRole("checkbox").check();
}

test("Una cancelación conserva el carrito y permite un pedido nuevo", async ({
  page,
  shop,
}) => {
  await pickup(page, shop);
  await page.locator("#pay").click();
  await page.reload();
  await page.getByText("Cancelar pedido").click();
  await expect(page.locator("#payment")).toHaveText("Cancelado");
  await page.getByText("Volver al carrito").click();
  await expect(page.locator("#pay")).toBeVisible();
  await expect(page.locator("#total")).toHaveText("1.490 €");
});
test("La compra vuelve a abrir el pedido tras perder la respuesta del servidor", async ({
  page,
  shop,
}) => {
  await pickup(page, shop);
  await page.route(
    "**/api/checkout",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await page.locator("#pay").click();
  await expect(page.locator("#form-error")).toContainText("conexión");
  await page.reload();
  await expect(page.locator("#payment")).toHaveText("Pendiente de pago");
  await page.getByText("Simular pago aprobado").click();
  await expect(page.locator("#payment")).toHaveText("Pagado");
  await shop.login();
  await page.locator("#orders").click();
  await expect(page.locator("#results .order-item")).toHaveCount(1);
});

test.describe("Retorno de Stripe Checkout", () => {
  // Dobles locales en ambos extremos. Nunca se contacta con el proveedor.
  test.use({
    payments: async ({}, use) => {
      const session = {
        id: "cs_test_checkout",
        mode: "payment",
        amount_total: 149000,
        currency: "eur",
        livemode: false,
        status: "open",
        payment_status: "unpaid",
        url: "https://checkout.stripe.com/c/pay/cs_test_checkout",
      };
      const sessions = {
        create: async (params) => Object.assign(session, params),
        retrieve: async () => session,
      };
      await use({
        mode: "stripe",
        stripe: { checkout: { sessions } },
        session,
      });
    },
  });
  test("Volver desde la pasarela solo confirma el pedido si Stripe lo ha cobrado", async ({
    page,
    shop,
    payments,
  }) => {
    const { session } = payments;
    await page.route("https://checkout.stripe.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<a href="' + session.success_url + '">Volver a Miga</a>',
      }),
    );
    await pickup(page, shop);
    await expect(page.locator("#pay")).toContainText("Pagar con Stripe");
    await page.locator("#pay").click();
    await expect(page).toHaveURL(session.url);
    await page.getByText("Volver a Miga").click();
    await expect(page.locator("#payment")).toHaveText("Pendiente de pago");
    await expect(page.getByText("Simular pago aprobado")).toHaveCount(0);
    await page.getByText("Continuar en Stripe").click();
    await expect(page).toHaveURL(session.url);
    Object.assign(session, {
      status: "complete",
      payment_status: "paid",
      payment_intent: "pi_test_paid",
    });
    await page.getByText("Volver a Miga").click();
    await expect(page.locator("#payment")).toHaveText("Pagado");
    await expect(page.locator("#reference")).toContainText(
      session.client_reference_id,
    );
    await shop.login();
    await page.locator("#orders").click();
    await expect(page.locator("#sales")).toContainText(
      "Stripe 1.490 € · Simulador 0 €",
    );
    await expect(page.locator("#results .order-item")).toHaveCount(1);
  });
});

test("Almacén en móvil, reposición, entrega parcial y exportación filtrada", async ({
  page,
  shop,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await shop.login();
  await page.getByRole("button", { name: "Almacén", exact: true }).click();
  await expect(page.locator("button.stock-row")).toHaveCount(25);
  await page.locator("#search").fill("M02-MAN");
  await page.locator("button.stock-row").click();
  await page.getByLabel("Controlar existencias").check();
  await page.getByText("Guardar configuración").click();
  await page.getByLabel("Existencias físicas").fill("1");
  await page.getByLabel("Motivo del ajuste").fill("Saldo inicial");
  await page.getByText("Guardar recuento").click();
  await expect(page.locator(".stock-tip")).toContainText("Reponer 4");
  await page.getByLabel("Proveedor", { exact: true }).fill("Taller Prueba");
  await page.getByLabel("Coste unitario sin IVA (€)").fill("412.36");
  await page.getByLabel("Entrega prevista").fill("2024-01-02");
  await page.getByText("Registrar compra").click();
  await expect(page.getByLabel("Unidades recibidas")).toHaveValue("4");
  await page.getByLabel("Unidades recibidas").fill("2");
  await page.getByText("Registrar recepción").click();
  await expect(page.locator("#stock-log")).toContainText("Recepción #1");
  await expect(page.locator("#stock-free")).toHaveText("3");
  await expect(page.locator("#stock-incoming")).toHaveText("2");
  await expect(page.locator("#stock-summary")).toContainText("824,72 €");
  await page.locator("#stock-close").click();
  await page.locator("#stock-filter").selectOption("late");
  await expect(page.locator(".stock-row .tag")).toHaveText("Con retraso");
  const download = page.waitForEvent("download");
  await page.locator("#export-stock").click();
  const file = await download;
  const csv = require("node:fs").readFileSync(await file.path(), "utf8");
  expect(csv.split("\r\n")).toHaveLength(2);
  expect(csv).toContain('"M02-MAN"');
  expect(csv).toContain('"3";"0";"3";"2"');
  expect(csv).not.toContain("Taller Prueba");
  expect(csv).toContain('"824,72"');
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.locator("button.stock-row").click();
  await expect(page.locator("#stock-log")).toContainText("Saldo inicial");
  await page.keyboard.press("Escape");
  await page.locator("#logout").click();
  await expect(page.locator("#stock-body")).toBeEmpty();
});

test("Al agotarse un tejido sigue disponible el presupuesto y se puede elegir otro color", async ({
  page,
  shop,
}) => {
  await shop.login();
  await page.locator("#inventory").click();
  await page.locator("button.stock-row").filter({ hasText: "M02-MAN" }).click();
  await page.getByLabel("Controlar existencias").check();
  await page.getByText("Guardar configuración").click();
  await expect(page.locator("#stock-log")).toContainText("mínimo");
  await page.goto(shop.url);
  await expect(page.locator("#add")).toBeDisabled();
  await expect(page.locator("#add")).toContainText("Agotado");
  await expect(page.locator("#quote")).toBeEnabled();
  await page.locator('#inicio [aria-label="Pistacho"]').click();
  await expect(page.locator("#add")).toBeEnabled();
});

test("Desde una reserva de almacén se localiza el pedido y se libera la última unidad", async ({
  page,
  shop,
  context,
}) => {
  await shop.login();
  await page.locator("#inventory").click();
  const row = page.locator("button.stock-row").filter({ hasText: "M02-MAN" });
  await row.click();
  await page.getByLabel("Controlar existencias").check();
  await page.getByText("Guardar configuración").click();
  await page.getByLabel("Existencias físicas").fill("1");
  await page.getByLabel("Motivo del ajuste").fill("Recuento inicial");
  await page.getByText("Guardar recuento").click();
  await expect(page.locator("#stock-free")).toHaveText("1");
  await page.locator("#stock-close").click();
  const buyer = await context.newPage();
  await buyer.goto(shop.url);
  await buyer.locator("#add").click();
  await expect(
    buyer.getByRole("button", { name: /Aumentar cantidad/ }),
  ).toBeDisabled();
  await buyer.locator("#continue").click();
  await buyer.getByLabel("Nombre y apellidos").fill("Prueba de reserva");
  await buyer.getByLabel("Correo electrónico").fill("stock@example.test");
  await buyer.getByLabel("Teléfono").fill("600000000");
  await buyer.getByRole("checkbox").check();
  await buyer.locator("#pay").click();
  await expect(buyer.locator("#notice")).toContainText("Reserva de almacén");
  await page.bringToFront();
  await page.locator("#refresh").click();
  await expect(page.locator("#stock-held")).toHaveText("1");
  await row.click();
  await page.getByRole("button", { name: /MIGA-.*1 uds/ }).click();
  await page.locator("#results .order-item").click();
  await expect(page.locator("#order-card")).toContainText("Prueba de reserva");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByText("Cancelar pedido").click();
  await expect(page.locator("#order-card")).toContainText("Cancelado");
  await page.locator("#close").click();
  await page.locator("#inventory").click();
  await expect(page.locator("#stock-held")).toHaveText("0");
  await expect(page.locator("#stock-free")).toHaveText("1");
  await buyer.bringToFront();
  await buyer.getByText("Actualizar estado").click();
  await expect(buyer.locator("#payment")).toHaveText("Cancelado");
});
