import { expect, test } from "@playwright/test";

test("clasifica una empresa y la asocia a un grupo sin duplicar la identidad", async ({ page }) => {
  const tokens = Date.now().toString().slice(-7);
  const agreement = `Convenio ${tokens}`;
  const advertising = `Publicidad ${tokens}`;
  const company = `Consorcio Alameda ${tokens}`;
  const group = `Convenios ${tokens}`;
  const taxNumber = `0020${tokens}`;
  const directoryRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "GET" && ["/api/admin/third-parties", "/api/admin/third-party-types"].includes(url.pathname)) {
      directoryRequests.push(url.pathname + url.search);
    }
  });

  await page.goto("/settings/external-companies");
  await expect(page.getByRole("heading", { name: "Empresas externas", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nueva empresa" })).toBeVisible();
  await expect.poll(() => directoryRequests.filter((path) => path.startsWith("/api/admin/third-parties?")).length).toBe(1);
  await page.getByRole("tab", { name: "Clasificaciones" }).click();
  await expect(page.getByRole("region", { name: "Clasificaciones" })).toBeVisible();

  for (const classification of [agreement, advertising]) {
    await page.getByRole("button", { name: "Nueva clasificación" }).click();
    const dialog = page.getByRole("dialog", { name: "Nueva clasificación" });
    await dialog.getByLabel("Nombre", { exact: true }).fill(classification);
    await dialog.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByRole("region", { name: "Clasificaciones" }).getByText(classification, { exact: true })).toBeVisible();
    const acknowledge = page.getByRole("button", { name: "Aceptar", exact: true });
    if (await acknowledge.isVisible()) await acknowledge.click();
  }

  await page.getByRole("tab", { name: "Empresas", exact: true }).click();
  await page.getByRole("button", { name: "Nueva empresa" }).click();
  const editor = page.getByRole("dialog", { name: "Nueva empresa externa" });
  await expect(editor.getByLabel("País fiscal")).toHaveCount(0);
  const lookup = page.waitForResponse((response) => response.url().includes(`documentNumber=${taxNumber}`));
  await editor.getByLabel("RUC").fill(taxNumber);
  expect((await lookup).status()).toBe(200);
  await expect(editor.getByText("Puedes registrar una empresa nueva con este documento.")).toHaveCount(0);
  await editor.getByLabel("Razón social").fill(company);
  await editor.getByRole("group", { name: "Clasificaciones" }).getByText(agreement, { exact: true }).click();
  await editor.getByRole("group", { name: "Clasificaciones" }).getByText(advertising, { exact: true }).click();
  await editor.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("heading", { name: "Empresa guardada" })).toBeVisible();
  await page.getByRole("button", { name: "Aceptar", exact: true }).click();
  await page.getByRole("textbox", { name: "Buscar empresa" }).fill(company);
  await expect(page.getByRole("region", { name: "Empresas externas" }).getByText(company, { exact: true })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto("/settings/benefits");
  await page.getByRole("button", { name: "Nuevo grupo" }).click();
  const groupEditor = page.getByRole("dialog", { name: "Nuevo grupo" });
  await groupEditor.getByLabel("Nombre", { exact: true }).fill(group);
  await groupEditor.getByLabel("Porcentaje de descuento").fill("20");
  await groupEditor.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Grupo registrado" })).toBeVisible();
  await page.getByRole("button", { name: "Aceptar", exact: true }).click();
  await page.goto("/settings/benefits");
  const row = page.getByRole("row").filter({ hasText: group });
  await row.getByRole("button", { name: /beneficiarios/i }).click();
  const beneficiaries = page.getByRole("dialog", { name: /Beneficiarios/ });
  await beneficiaries.getByRole("tab", { name: /Empresas externas/ }).click();
  await beneficiaries.getByRole("searchbox", { name: "Buscar beneficiario" }).fill(taxNumber);
  const option = beneficiaries.getByRole("checkbox", { name: company, exact: true });
  await expect(option).toHaveCount(1);
  await option.check();
  await beneficiaries.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(beneficiaries).toHaveCount(0);
  expect(directoryRequests.filter((path) => path.includes(`documentNumber=${taxNumber}`))).toHaveLength(1);
});

test("usa el país fiscal del local cuando la empresa no tiene país registrado", async ({ page }) => {
  const legacy = {
    id: "00000000-0000-0000-0000-000000000001", name: "Empresa migrada",
    country: "", documentType: "", documentNumber: "", tradeName: "",
    active: true, version: "1", types: [], needsReview: true,
  };
  const match = { ...legacy, id: "00000000-0000-0000-0000-000000000003",
    tradeName: "Alameda", phone: "987654321", email: "contacto@alameda.pe",
    name: "Empresa sugerida", country: "PE", documentType: "RUC", documentNumber: "20601123456",
  };
  const lookups: string[] = [];
  let releasePrefixLookup!: () => void;
  const prefixLookupGate = new Promise<void>((resolve) => { releasePrefixLookup = resolve; });
  const foreign = {
    ...legacy, id: "00000000-0000-0000-0000-000000000002", name: "Empresa extranjera",
    country: "CL", documentType: "TAX_ID", documentNumber: "0012345-K",
    needsReview: false,
  };
  await page.route("**/api/admin/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    switch (path) {
      case "/api/admin/context":
        await route.fulfill({ json: {
          user: { id: "test-admin", name: "Pruebas", platformAdmin: false },
          organization: { id: "test-org", name: "Restaurante de prueba" },
          location: { id: "test-location", name: "Local peruano", country: "PE", timezone: "America/Lima" },
          modules: { locales: true }, menuAccess: ["empresas_externas"],
          permissions: ["third_parties.read", "third_parties.manage"], setupRequired: false,
        } });
        return;
      case "/api/admin/third-parties": {
        const lookup = url.searchParams.get("documentNumber") ?? url.searchParams.get("documentPrefix");
        if (lookup) lookups.push(lookup);
        if (lookup === "2060") await prefixLookupGate;
        const items = lookup ? (["2060", match.documentNumber].includes(lookup) ? [match] : []) : [legacy, foreign];
        await route.fulfill({ json: {
          items, total: items.length, defaultCountry: "PE", types: [
            { id: "one", name: "Convenio", active: true, system: false },
            { id: "two", name: "Publicidad", active: true, system: false },
          ],
          countries: [
            { code: "CL", name: "Chile", documentType: "TAX_ID" },
            { code: "PE", name: "Perú", documentType: "RUC" },
          ],
        } });
        return;
      }
      case `/api/admin/third-parties/${legacy.id}`:
        await route.fulfill({ json: legacy });
        return;
      case `/api/admin/third-parties/${foreign.id}`:
        await route.fulfill({ json: foreign });
        return;
      case `/api/admin/third-parties/${match.id}`:
        await route.fulfill({ json: match });
        return;
      default:
        await route.fulfill({ status: 503, json: { message: "Servicio ajeno a esta prueba." } });
    }
  });

  await page.goto("/settings/external-companies");
  const companies = page.getByRole("region", { name: "Empresas externas" });
  await page.getByRole("button", { name: "Nueva empresa" }).click();
  const create = page.getByRole("dialog", { name: "Nueva empresa externa" });
  await expect(create.getByLabel("País fiscal")).toHaveCount(0);
  const ruc = create.getByLabel("RUC");
  await ruc.fill("206");
  await expect(create.getByRole("region", { name: "Coincidencias de documento" })).toHaveCount(0);
  const originalInput = await ruc.elementHandle();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await ruc.fill("2060");
  const loading = ruc.locator("..").getByRole("status", { name: "Buscando empresa" });
  await expect(loading).toBeVisible();
  expect(await originalInput!.evaluate((node) => node instanceof HTMLInputElement && node.isConnected && document.activeElement === node && node.selectionStart === 4)).toBe(true);
  await expect(loading.locator("i")).toHaveCount(3);
  await expect(create.locator(".ds-skeleton")).toHaveCount(0);
  expect(await loading.locator("i").first().evaluate((node) => getComputedStyle(node).animationName)).toBe("input-lookup-pulse");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await loading.locator("i").first().evaluate((node) => getComputedStyle(node).animationName)).toBe("input-lookup-pulse-reduced");
  releasePrefixLookup();
  await expect(create.getByRole("button", { name: /Empresa sugerida/ })).toBeVisible();
  expect(lookups).toEqual(["2060"]);
  expect(await originalInput!.evaluate((node) => node instanceof HTMLInputElement && node.isConnected && document.activeElement === node && node.selectionStart === 4)).toBe(true);
  const emptyLookup = page.waitForResponse((response) => response.url().includes("documentNumber=20609999999"));
  await ruc.fill("20609999999");
  await emptyLookup;
  await expect(create.getByText("Puedes registrar una empresa nueva con este documento.")).toHaveCount(0);
  expect(lookups).toEqual(["2060", "20609999999"]);
  const classifications = create.getByRole("group", { name: "Clasificaciones" });
  await classifications.getByText("Convenio", { exact: true }).click();
  await classifications.getByText("Publicidad", { exact: true }).click();
  await expect(classifications.getByRole("checkbox", { name: "Convenio" })).toBeChecked();
  await expect(classifications.getByRole("checkbox", { name: "Publicidad" })).toBeChecked();

  await ruc.fill(match.documentNumber);
  const filled = page.getByRole("dialog", { name: "Editar empresa externa" });
  await expect(filled.getByLabel("RUC")).toHaveValue(match.documentNumber);
  await expect(filled.getByLabel("Razón social")).toHaveValue(match.name);
  await expect(filled.getByLabel("Nombre comercial")).toHaveValue(match.tradeName);
  await expect(filled.getByLabel("Teléfono")).toHaveValue(match.phone);
  await expect(filled.getByLabel("Correo electrónico")).toHaveValue(match.email);
  await expect(filled.getByRole("button", { name: "Usar esta empresa" })).toHaveCount(0);
  await filled.getByLabel("RUC").fill("20609999999");
  await expect(create.getByLabel("Razón social")).toHaveValue("");
  await expect(create.getByLabel("RUC")).toHaveValue("20609999999");
  await page.goto("/settings/external-companies");

  const editor = page.getByRole("dialog", { name: "Editar empresa externa" });
  await companies.getByRole("row", { name: /Empresa migrada/ }).getByRole("button", { name: "Editar" }).click();
  await expect(editor.getByLabel("País fiscal")).toHaveCount(0);
  await expect(editor.getByLabel("RUC")).toBeVisible();
  await editor.getByRole("button", { name: "Cancelar" }).click();

  await companies.getByRole("row", { name: /Empresa extranjera/ }).getByRole("button", { name: "Editar" }).click();
  await expect(editor.getByLabel("País fiscal")).toHaveCount(0);
  await expect(editor.getByLabel("Número de documento fiscal")).toHaveValue("0012345-K");
});
