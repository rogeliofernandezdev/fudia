import test from "node:test";
import assert from "node:assert/strict";
import {chromium,expect} from "@playwright/test";
import {orderConsumptionFixture} from "./helpers/order-consumption-fixture.mjs";

test("stock de comanda: cambios externos sin HTTP y movimiento propio sin esperar Firestore",{skip:process.env.FUDIA_STOCK_BROWSER!=="1",timeout:180000},async()=>{
 const fixture=await orderConsumptionFixture({initialStock:5});let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const route of ["/salon","/orders"])for(const width of [1440,390]){
   fixture.reset();const page=await browser.newPage({viewport:{width,height:900}});
   const errors=[];page.on("pageerror",error=>errors.push(error.message));
   await page.goto(fixture.origin+route);
   const open=async()=>{
    if(route==="/orders")await page.getByRole("button",{name:"Ver detalle de 04",exact:true}).click();
    else await page.getByRole("button",{name:/Mesa 04,/}).click();
    await page.getByRole("button",{name:"Agregar productos",exact:true}).click();
   };
   await open();
   const card=page.locator(".cmd-item").filter({hasText:"Lomo saltado de prueba"});
   await expect(card.getByText("Quedan 5",{exact:true})).toBeVisible();
   await page.getByRole("button",{name:"Agregar Lomo saltado de prueba",exact:true}).click();
   await expect(card.getByRole("button",{name:"Aumentar Lomo saltado de prueba",exact:true})).toBeVisible();
   // Wait for the selected-products source to be tracked before a remote change.
   await expect.poll(()=>fixture.requests.filter(r=>r.path==="/api/admin/product-availability"&&r.query.includes("productIds=")).length).toBe(1);
   const before=fixture.requests.filter(r=>r.path==="/api/admin/product-availability").length;
   await page.evaluate(packets=>packets.forEach(packet=>window.orderFixture.deliver(packet)),fixture.stockPackets(3));
   await expect(card.getByText("Quedan 3",{exact:true})).toBeVisible({timeout:2000});
   assert.equal(fixture.requests.filter(r=>r.path==="/api/admin/product-availability").length,before,"el DTO remoto se aplica desde memoria sin releer HTTP");
   if(width===390)await page.getByRole("button",{name:/Ver comanda:/}).click();
   await page.getByRole("button",{name:"Agregar y enviar a cocina",exact:true}).click();
   await expect(page.locator(".order-detail-line").filter({hasText:"Lomo saltado de prueba"})).toBeVisible();
   await page.getByRole("button",{name:"Agregar productos",exact:true}).click();
   await expect(card.getByText("Quedan 2",{exact:true})).toBeVisible({timeout:2000});
   const catalogReads=fixture.requests.filter(r=>r.path==="/api/admin/product-availability"&&r.query.includes("pageSize=24"));
   assert.equal(catalogReads.length,2,"carga inicial y una sola lectura autoritativa tras confirmar el movimiento");
   assert.equal(fixture.requests.filter(r=>r.method==="POST").length,1,"no se duplica el consumo");
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   assert.deepEqual(errors,[]);
   console.log(`${route} ${width}px: stock 5 → 3 por DTO sin HTTP; 3 → 2 tras consumo, una lectura por fuente`);
   await page.close();
  }
 }finally{await browser?.close();await fixture.close()}
});
