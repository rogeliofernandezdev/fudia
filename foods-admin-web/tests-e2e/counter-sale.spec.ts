import {expect,test} from "@playwright/test";
import {readSeed} from "./support/seed";

// Las pantallas operativas mantienen conexiones SSE. Tras completar las
// aserciones, salir de la aplicación las termina antes de que Playwright cierre
// el contexto y su traza. En fallo se conserva la pantalla para el diagnóstico.
test.afterEach(async({page},testInfo)=>{
  if(testInfo.status===testInfo.expectedStatus)await page.goto("about:blank");
});

// Flujo de negocio de punta a punta por la venta por mostrador, con el seed del
// orquestador: turno en Caja → comanda manual en Pedidos → cola de Cocina → cobro
// en efectivo en Cobros. Corre en escritorio y en 390 px: en móvil la comanda se
// confirma desde la hoja «Ver comanda» y el segundo proyecto reutiliza el turno que
// dejó abierto el primero (la caja principal solo admite uno).
test("venta por mostrador de alta a cobro",async({page})=>{
  const{products}=readSeed();
  const dish=products.find(item=>item.name.includes("Lomo"));
  const drink=products.find(item=>item.name.includes("Chicha"));
  if(!dish||!drink)throw new Error("El seed no incluye los productos de la carta E2E.");
  const customer=`Cliente E2E ${crypto.randomUUID().slice(0,8)}`;

  // Turno de caja: sin turno abierto no se puede cobrar, así que se abre la primera vez.
  await page.goto("/cash");
  await expect(page.getByRole("heading",{name:"Caja principal"})).toBeVisible();
  const openShift=page.getByRole("button",{name:"Iniciar turno"});
  if(await openShift.isVisible()){
    await openShift.click();
    await page.getByRole("dialog").getByRole("button",{name:"Iniciar turno"}).click();
    await expect(page.getByRole("heading",{name:"Turno iniciado"})).toBeVisible();
    await page.getByRole("button",{name:"Aceptar"}).click();
  }

  // Comanda manual por mostrador con los productos sembrados.
  await page.goto("/orders");
  await page.getByRole("button",{name:"Nuevo pedido"}).click();
  const details=page.getByRole("dialog");
  await details.getByLabel("Nombre del cliente").fill(customer);
  await details.getByRole("button",{name:"Continuar"}).click();
  const comanda=page.getByRole("dialog");
  for(const product of [dish,drink]){
    await comanda.getByLabel("Buscar en la carta").fill(product.name);
    const add=comanda.getByRole("button",{name:`Agregar ${product.name}`});
    await expect(add).toBeVisible();
    await add.click();
  }
  const sheet=page.getByRole("button",{name:/Ver comanda:/});
  if(await sheet.isVisible())await sheet.click();
  await page.getByRole("button",{name:"Enviar a cocina"}).click();
  await expect(page.getByRole("heading",{name:"Pedido registrado"})).toBeVisible();
  await page.getByRole("button",{name:"Aceptar"}).click();

  // Cocina recibe la comanda en la cola de pendientes (el pedido se identifica por
  // cliente y platos, nunca por el código interno de la base).
  await page.goto("/kitchen");
  const pending=page.locator("section.kitchen-lane").filter({has:page.getByRole("heading",{name:"POR PREPARAR",exact:true})});
  await expect(pending.getByText(dish.name).first()).toBeVisible();
  await expect(pending.getByText(drink.name).first()).toBeVisible();

  // Cobro en efectivo con el turno abierto; el pedido pagado sale de la cola de Cobros.
  await page.goto("/pos");
  await page.getByLabel("Buscar pedidos por cliente o mesa").fill(customer);
  await expect(page.getByRole("button",{name:/^Cobrar PED-/}).filter({visible:true})).toHaveCount(1);
  await page.getByRole("button",{name:/^Cobrar PED-/}).filter({visible:true}).click();
  const checkout=page.getByRole("dialog");
  const efectivo=checkout.getByRole("radio",{name:"Efectivo",exact:true});
  await expect(efectivo).toBeVisible();
  await efectivo.check();
  const exacto=checkout.getByRole("button",{name:"Exacto"});
  await expect(exacto).toBeVisible();
  await exacto.click();
  await checkout.getByRole("button",{name:"Cobrar",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Cobro registrado"})).toBeVisible();
  await page.goto("/pos");
  await page.getByLabel("Buscar pedidos por cliente o mesa").fill(customer);
  await expect(page.getByText("Sin coincidencias")).toBeVisible();
});
