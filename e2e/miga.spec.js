const { test: base, expect } = require("@playwright/test");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { createApp } = require("../server");

// Cada prueba usa una tienda y una base efímeras, aisladas de npm start.
const test = base.extend({
  shop: async ({ page }, use) => {
    const password = randomUUID();
    const app = createApp({ database: ":memory:", password });
    app.listen(0, "127.0.0.1");
    await once(app, "listening");
    const url = "http://127.0.0.1:" + app.address().port;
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
  await expect(second.locator("dialog")).toBeVisible();
  await page.locator("#logout").click();
  await expect(second.locator("#login")).toBeVisible();
  await expect(second.locator("dialog")).not.toBeVisible();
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
        "#bag",
        "#menu",
        ".stamp",
        "#prev",
        "#next",
        "#thumbs",
        ".controls > div:first-child",
        ".sizes",
        "#quote",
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
