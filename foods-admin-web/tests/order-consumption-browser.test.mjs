import test from "node:test";
import assert from "node:assert/strict";
import {chromium,expect} from "@playwright/test";
import {orderConsumptionFixture} from "./helpers/order-consumption-fixture.mjs";

test("agregar consumo vuelve al detalle con los productos confirmados sin esperar Firestore",{skip:process.env.FUDIA_ORDER_BROWSER!=="1",timeout:240000},async()=>{
 const fixture=await orderConsumptionFixture();let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const route of ["/orders","/salon"])for(const width of [1440,390]){
   fixture.reset();const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
   const errors=[];page.on("pageerror",error=>errors.push(error.message));
   await page.goto(fixture.origin+route);
   if(route==="/orders")await page.getByRole("button",{name:"Ver detalle de 04",exact:true}).click();
   else await page.getByRole("button",{name:/Mesa 04,/}).click();
   const detail=page.getByRole("dialog").filter({has:page.getByRole("heading",{name:"Mesa 04",exact:true})});
   await expect(detail.locator('.order-detail-line').filter({hasText:"Caldo de Gallina Tradicional"})).toBeVisible();
   await detail.getByRole("button",{name:"Agregar productos",exact:true}).click();
   await page.getByRole("button",{name:`Agregar Lomo saltado de prueba`,exact:true}).click();
   if(width===390)await page.getByRole("button",{name:/Ver comanda:/}).click();
   const sent=page.waitForResponse(response=>response.url().endsWith("/items")&&response.request().method()==="POST");
   await page.getByRole("button",{name:"Agregar y enviar a cocina",exact:true}).click();await sent;
   await expect(detail.locator('.order-detail-line').filter({hasText:"Lomo saltado de prueba"})).toBeVisible({timeout:3000});
   await expect(detail.locator(".modal-summary-total")).toHaveText("Saldo pendienteS/ 55.00");
   assert.equal(fixture.requests.filter(r=>r.method==="POST").length,1,"una sola escritura");
   assert.equal(fixture.requests.filter(r=>r.path==="/api/admin/orders/preview-order"&&r.method==="GET").length,1,"la respuesta del envío actualiza el detalle sin otro GET");
   // A memory refetch and the old initial snapshot must not restore the previous detail.
   await page.evaluate(async()=>{
    window.orderFixture.deliver({source:"/v1/admin/orders/preview-order",version:"1",status:200,topics:["orders"],payload:JSON.stringify({id:"preview-order",items:[],total:"30"})});
    await window.orderFixture.client.invalidateQueries({queryKey:["order","preview-order"]});
   });
   await expect(detail.locator('.order-detail-line').filter({hasText:"Lomo saltado de prueba"})).toBeVisible();
   await page.evaluate(packet=>window.orderFixture.deliver(packet),fixture.packet());
   await expect(detail.locator('.order-detail-line').filter({hasText:"Lomo saltado de prueba"})).toBeVisible();
   assert.deepEqual(errors,[]);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   console.log(`${route} ${width}px: detalle actualizado, total S/ 55.00, 1 POST y 1 GET inicial de detalle`);
   await page.close();
  }
 }finally{await browser?.close();await fixture.close()}
});
