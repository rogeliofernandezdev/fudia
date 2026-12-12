import test from "node:test";
import assert from "node:assert/strict";
import {mkdirSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {chromium,expect} from "@playwright/test";
import {orderConsumptionFixture} from "./helpers/order-consumption-fixture.mjs";

// Real managers and independent browser contexts. API/transport/role fixtures
// are synthetic: this does not claim to verify Firebase IAM or server auth.
test("mozo agrega productos y el mismo modal del cajero cambia solo al recibir el DTO, sin polling",{skip:process.env.FUDIA_CROSS_USER_BROWSER!=="1",timeout:240000},async()=>{
 const fixture=await orderConsumptionFixture(),artifacts=resolve(".cache/order-cross-user");mkdirSync(artifacts,{recursive:true});
 let browser;
 const errors=[];
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  const cashierContext=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:"reduce"});
  const waiterContext=await browser.newContext({viewport:{width:390,height:900},reducedMotion:"reduce"});
  const cashier=await cashierContext.newPage(),waiter=await waiterContext.newPage();
  for(const page of [cashier,waiter])page.on("pageerror",error=>errors.push(error.message));
  await cashier.goto(fixture.origin+"/orders?role=cashier");
  await cashier.getByRole("button",{name:"Ver detalle de 04",exact:true}).click();
  const cashierModal=cashier.getByRole("dialog");
  await expect(cashierModal.locator(".order-detail-line").filter({hasText:"Caldo de Gallina Tradicional"})).toBeVisible();
  await expect(cashierModal.locator(".modal-summary-total")).toHaveText("Saldo pendienteS/ 30.00");
  assert.equal(await cashierModal.getByRole("button",{name:"Agregar productos",exact:true}).count(),0,"el cajero está consultando, no editando");
  await cashier.screenshot({path:resolve(artifacts,"cashier-before.png")});

  await waiter.goto(fixture.origin+"/salon?role=waiter");
  await waiter.getByRole("button",{name:/Mesa 04,/}).click();
  await waiter.getByRole("dialog").getByRole("button",{name:"Agregar productos",exact:true}).click();
  await waiter.getByRole("button",{name:"Agregar Lomo saltado de prueba",exact:true}).click();
  await waiter.getByRole("button",{name:/Ver comanda:/}).click();
  const gets=()=>fixture.requests.filter(r=>r.method==="GET"&&r.path==="/api/admin/orders/preview-order").length;
  const before=gets();
  const sent=waiter.waitForResponse(response=>response.url().endsWith("/items")&&response.request().method()==="POST");
  await waiter.getByRole("button",{name:"Agregar y enviar a cocina",exact:true}).click();
  assert.equal((await sent).status(),200);
  await expect(waiter.getByRole("dialog").locator(".order-detail-line").filter({hasText:"Lomo saltado de prueba"})).toBeVisible();

  // A server write cannot change another browser's local cache by itself.
  await expect(cashierModal.locator(".modal-summary-total")).toHaveText("Saldo pendienteS/ 30.00");
  await expect(cashierModal.locator(".order-detail-line").filter({hasText:"Lomo saltado de prueba"})).toHaveCount(0);
  await cashier.clock.install();await cashier.clock.fastForward(300000);
  assert.equal(gets(),before,"cinco minutos no provocan polling del pedido");
  await expect(cashierModal.locator(".modal-summary-total")).toHaveText("Saldo pendienteS/ 30.00");

  // Deliver only to the cashier, through the production DTO/cache machinery.
  await cashier.evaluate(packet=>window.orderFixture.deliver(packet),fixture.packet());
  await cashier.clock.fastForward(1000);
  await expect(cashierModal.locator(".order-detail-line").filter({hasText:"Lomo saltado de prueba"})).toBeVisible();
  await expect(cashierModal.locator(".modal-summary-total")).toHaveText("Saldo pendienteS/ 55.00");
  assert.equal(gets(),before,"el DTO actualiza el modal sin GET adicional");
  assert.equal(fixture.requests.filter(r=>r.method==="POST").length,1);
  assert.equal(cashier.url(),fixture.origin+"/orders?role=cashier","no se navega ni recarga la página del cajero");
  assert.deepEqual(errors,[]);
  await cashier.screenshot({path:resolve(artifacts,"cashier-after.png")});
  await waiter.screenshot({path:resolve(artifacts,"waiter-after.png")});
  const result={passed:true,scenario:"mozo en Salón agrega; cajero consulta Pedidos",independentBrowserContexts:true,initialTotal:"30.00",finalTotal:"55.00",sameModal:true,idleMinutes:5,extraOrderGets:gets()-before,writes:1,errors,transport:"synthetic DTO delivery; real components and cache"};
  writeFileSync(resolve(artifacts,"result.json"),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{await browser?.close();await fixture.close()}
});
