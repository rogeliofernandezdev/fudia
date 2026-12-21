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

test("abre Conectar delivery y permite elegir el proveedor antes de ingresar el código", async ({ page }) => {
  const deliveryType = { id: "delivery", name: "Delivery", active: true, system: true };
  const company = {
    id: "test-company", name: "Empresa delivery de prueba", tradeName: "", country: "PE",
    documentType: "", documentNumber: "", active: true, version: "1", types: [deliveryType],
  };
  await page.route("**/api/admin/**", async (route) => {
    switch (new URL(route.request().url()).pathname) {
      case "/api/admin/context":
        await route.fulfill({ json: {
          user: { id: "test-admin", name: "Pruebas", platformAdmin: false },
          organization: { id: "test-org", name: "Restaurante de prueba" },
          location: { id: "test-location", name: "Local de prueba", country: "PE", timezone: "America/Lima" },
          modules: { locales: true }, menuAccess: ["empresas_externas"],
          permissions: ["third_parties.read", "third_parties.manage"], setupRequired: false,
        } });
        return;
      case "/api/admin/third-parties":
        await route.fulfill({ json: {
          items: [company], total: 1, defaultCountry: "PE", types: [deliveryType],
          countries: [{ code: "PE", name: "Perú", documentType: "RUC" }],
        } });
        return;
      case "/api/admin/delivery-integrations":
        await route.fulfill({ json: {
          enabled: true, connections: [], publications: [],
          providers: [
            { code: "delivery-a", name: "Delivery A", priceStepCents: 10 },
            { code: "delivery-b", name: "Delivery B", priceStepCents: 1 },
          ],
        } });
        return;
      default:
        await route.fulfill({ status: 503, json: { message: "Servicio ajeno a esta prueba." } });
    }
  });

  await page.goto("/settings/external-companies");
  const row = page.getByRole("row").filter({ hasText: company.name });
  await row.getByRole("button", { name: "Conectar delivery", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Conectar delivery", exact: true });
  const provider = dialog.getByLabel("Proveedor de delivery");
  const code = dialog.getByLabel("Código de vinculación");
  await expect(dialog).toBeVisible();
  await expect(code).toBeDisabled();
  await provider.selectOption({ label: "Delivery B" });
  await expect(code).toBeEnabled();
  await code.fill("codigo-de-prueba");
  await expect(dialog.getByRole("button", { name: "Conectar", exact: true })).toBeEnabled();
});

test("prueba la conexión desde Credenciales después de guardar el path y token", async ({ page }) => {
  const deliveryType = { id: "delivery", name: "Delivery", active: true, system: true };
  const company = {
    id: "test-company", name: "Empresa delivery de prueba", tradeName: "", country: "PE",
    documentType: "", documentNumber: "", active: true, version: "1", types: [deliveryType],
  };
  const connection = {
    id: "test-connection", companyId: company.id, provider: "warigoo", businessName: company.name,
    active: true, stockEnabled: false, outboundConfigured: true, orderCredentialConfigured: true,
    basePath: "https://provider.example/api",
  };
  const path = "http://127.0.0.1:8082/api/v1/integrations/fudia";
  const token = "synthetic-delivery-token-for-browser-test";
  const verification = {
    level: "declared", code: "ok", checkedAt: "2026-12-21T12:00:00Z",
    contract: { version: "1.0.0", operations: ["inventory.availability"] },
  };
  let saved = false;
  let tested = false;
  let reads = 0;
  await page.route("**/api/admin/**", async (route) => {
    switch (new URL(route.request().url()).pathname) {
      case "/api/admin/context":
        await route.fulfill({ json: {
          user: { id: "test-admin", name: "Pruebas", platformAdmin: false },
          organization: { id: "test-org", name: "Restaurante de prueba" },
          location: { id: "test-location", name: "Local de prueba", country: "PE", timezone: "America/Lima" },
          modules: { locales: true }, menuAccess: ["empresas_externas"],
          permissions: ["third_parties.read", "third_parties.manage"], setupRequired: false,
        } });
        return;
      case "/api/admin/third-parties":
        await route.fulfill({ json: { items: [company], total: 1, defaultCountry: "PE", types: [deliveryType], countries: [] } });
        return;
      case "/api/admin/delivery-integrations":
        reads++;
        await route.fulfill({ json: {
          enabled: true, providers: [{ code: "warigoo", name: "WariGoo", priceStepCents: 1 }], publications: [],
          connections: [{ ...connection, basePath: saved ? path : connection.basePath, ...(tested ? { verification } : {}) }],
        } });
        return;
      case "/api/admin/delivery-integrations/test-connection/outbound-credential":
        expect(route.request().method()).toBe("PUT");
        expect(route.request().postDataJSON()).toEqual({ basePath: path, token });
        saved = true;
        await route.fulfill({ status: 204 });
        return;
      case "/api/admin/delivery-integrations/test-connection/test":
        expect(route.request().method()).toBe("POST");
        const body = route.request().postDataJSON();
        if (body) {
          expect(saved).toBe(false);
          expect(body).toEqual({ basePath: path, token });
        } else {
          expect(saved).toBe(true);
          tested = true;
        }
        await route.fulfill({ json: verification });
        return;
      default:
        await route.fulfill({ status: 503, json: { message: "Servicio ajeno a esta prueba." } });
    }
  });
  for (const width of [1280, 390]) {
    saved = false;
    tested = false;
    reads = 0;
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings/external-companies");
    await page.getByRole("row").filter({ hasText: company.name }).getByRole("button", { name: "Administrar integración" }).click();
    const modal = page.getByRole("dialog", { name: "Integración de delivery" });
    await expect(modal.getByRole("button", { name: "Probar conexión" })).toHaveCount(0);
    await modal.getByRole("tab", { name: "Credenciales" }).click();
    const testButton = modal.getByRole("button", { name: "Probar conexión", exact: true });
    const saveButton = modal.getByRole("button", { name: "Guardar", exact: true });
    const pathInput = modal.getByLabel("Path principal del proveedor");
    const tokenInput = modal.getByLabel(/Token del proveedor/);
    await expect(testButton).toBeVisible();
    const readsBeforeWrite = reads;
    await pathInput.fill(path);
    await expect(testButton).toBeEnabled();
    await expect(saveButton).toBeDisabled();
    await tokenInput.fill("corto");
    await expect(testButton).toBeDisabled();
    await tokenInput.fill(` ${token} `);
    await expect(testButton).toBeEnabled();
    await expect(saveButton).toBeEnabled();
    if (width === 1280) {
      await testButton.click();
      await expect(modal.getByText("Contrato compatible", { exact: false })).toBeVisible();
      expect(saved).toBe(false);
      await expect(tokenInput).toHaveValue(` ${token} `);
      await saveButton.click();
      await expect(tokenInput).toHaveValue("");
      await expect.poll(() => reads).toBe(readsBeforeWrite + 1);
    } else {
      await saveButton.click();
      await expect(tokenInput).toHaveValue("");
      await expect.poll(() => reads).toBe(readsBeforeWrite + 1);
      await testButton.click();
      await expect(modal.getByText("Contrato compatible", { exact: false })).toBeVisible();
      await expect.poll(() => reads).toBe(readsBeforeWrite + 2);
    }
    expect(await modal.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await modal.getByRole("tab", { name: "General" }).click();
    await expect(modal.getByText("Compatible (v1.0.0)")).toBeVisible();
    await expect(modal.getByRole("button", { name: "Probar conexión" })).toHaveCount(0);
  }
});
