import test from "node:test";
import assert from "node:assert/strict";
import {chromium,expect} from "@playwright/test";
import {modalSyncFixture} from "./helpers/modal-sync-fixture.mjs";

test("los detalles abiertos reciben DTO sin GET adicionales y la edición conserva el borrador",{skip:process.env.FUDIA_MODAL_BROWSER!=="1",timeout:240000},async()=>{
 const fixture=await modalSyncFixture();let browser;
 const artifacts=[];
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const width of [1440,390])for(const [route,kind]of [["customers","customer"],["cash","cash"],["sales","order"],["pos","order"],["payments","payment"],["purchases","purchase"]]){
   fixture.reset();const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"}),errors=[];
   page.on("pageerror",error=>errors.push(error.message));
   try{
    await page.goto(`${fixture.origin}/${route}`);
    await page.getByRole("button",{name:/^Ver (detalle|turno|el detalle)/}).first().click();
    const dialog=page.getByRole("dialog").last();await expect(dialog).toBeVisible();
    await expect.poll(()=>fixture.requests.some(r=>r.source.includes(route==="customers"?"customers/customer":route==="cash"?"cash-shifts/shift":route==="payments"?"pay-notifications/detected":route==="purchases"?"purchase-orders/purchase":"pos/orders/order"))).toBe(true);
    const before=fixture.requests.length;
    await page.evaluate(packets=>window.modalFixture.deliver(packets),fixture.change(kind));
    if(route==="customers")await expect(dialog).toContainText("Ana actualizada");
    else if(route==="cash")await expect(dialog).toContainText("470.00");
    else if(route==="payments")await expect(dialog.locator(".status")).toContainText("Asociado");
    else if(route==="purchases")await expect(dialog).toContainText("12");
    else await expect(dialog.locator(".modal-summary-total")).toContainText("10.00");
    assert.equal(fixture.requests.length,before,`${route}: el DTO actualiza el modal sin GET`);
    if(route==="customers"){
     await dialog.getByRole("button",{name:/Cerrar/}).first().click();
     await page.getByRole("button",{name:/^Editar/}).first().click();
     const name=page.getByRole("textbox",{name:"Nombre",exact:true});await name.fill("Borrador local");
     await page.evaluate(packets=>window.modalFixture.deliver(packets),fixture.change("customer"));
     await expect(page.getByRole("dialog")).toContainText("Otra persona actualizó este cliente");
     await expect(name).toHaveValue("Borrador local");
     await page.getByRole("button",{name:"Guardar",exact:true}).click();
     await expect(page.getByRole("dialog")).toHaveCount(0);
     await page.getByRole("button",{name:/^Ver detalle/}).first().click();
     await expect(page.getByRole("dialog")).toContainText("Borrador local");
    }
    assert.deepEqual(errors,[],`${route}: errores JavaScript`);assert.deepEqual(fixture.unhandled,[],`${route}: rutas inesperadas`);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${route}: sin desborde`);
    artifacts.push({route,width,requests:fixture.requests.slice()});
    console.log(`${route} ${width}px: detalle en vivo, sin GET por el DTO, sin errores ni desborde`);
   }catch(error){console.log(`${route} ${width}px`,await page.locator("body").innerText(),errors,fixture.unhandled);throw error}
   finally{await page.close()}
  }
 }finally{await browser?.close();await fixture.close()}
});

test("los formularios abiertos conservan importes y cantidades y validan los límites actualizados",{skip:process.env.FUDIA_MODAL_FORMS!=="1",timeout:240000},async()=>{
 const fixture=await modalSyncFixture();let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const scenario of (process.env.FUDIA_MODAL_SCENARIOS??"pos,receive,return,close").split(",")){
   fixture.reset();const page=await browser.newPage({viewport:{width:390,height:900},reducedMotion:"reduce"}),errors=[];
   page.on("pageerror",error=>errors.push(error.message));
   try{
    await page.goto(`${fixture.origin}/${scenario==="pos"?"pos":scenario==="close"?"cash":"purchases"}`);
    if(scenario==="pos"){
     await page.getByRole("button",{name:/^Cobrar PED/}).click();
     const input=page.getByRole("textbox",{name:"Número de operación"});await input.fill("Referencia local");
     await page.getByRole("button",{name:/Cobrar solo una parte/}).click();
     const amount=page.getByRole("textbox",{name:"Monto de este cobro"});
     await amount.fill("15");
     const before=fixture.requests.length;
     await page.evaluate(packets=>window.modalFixture.deliver(packets),fixture.change("order"));
     await expect(page.getByRole("dialog")).toContainText("El saldo del pedido cambió");
     await expect(input).toHaveValue("Referencia local");
     await expect(amount).toHaveValue(/^15(?:[.,]00)?$/);
     assert.equal(fixture.requests.length,before,"el saldo del formulario cambia sin GET");
     await page.getByRole("button",{name:"Cobrar",exact:true}).click();
     await expect(page.getByRole("dialog")).toContainText("El monto no puede superar el saldo pendiente");
     assert.equal(fixture.requests.some(r=>r.method==="POST"),false,"no cobra el importe obsoleto");
    }else if(scenario==="receive"){
     await page.getByRole("tab",{name:/Recepciones/}).click();
     await page.getByRole("button",{name:"Continuar",exact:true}).filter({visible:true}).first().click();
     const input=page.getByRole("spinbutton",{name:"Recibir ahora de Arroz"});await input.fill("9");
     const before=fixture.requests.length;
     await page.evaluate(packets=>window.modalFixture.deliver(packets),fixture.change("purchase"));
     await expect(page.getByRole("dialog")).toContainText("La orden cambió");await expect(input).toHaveValue("9");
     assert.equal(fixture.requests.length,before);
     await page.getByRole("dialog").getByRole("button",{name:/Registrar|Confirmar/}).last().click();
     await expect(page.getByRole("dialog")).toContainText("No puede superar la cantidad pendiente");
     assert.equal(fixture.requests.some(r=>r.method==="POST"),false);
    }else if(scenario==="return"){
     await page.getByRole("button",{name:/^Ver (detalle|el detalle)/}).filter({visible:true}).first().click();
     await page.getByRole("button",{name:/^Ver recepción/}).click();
     const receipt=page.getByRole("dialog").last();await expect(receipt).toContainText("Recepción de compra");
     const before=fixture.requests.length;
     await page.evaluate(packets=>window.modalFixture.deliver(packets),fixture.change("purchase"));
     await expect(receipt.locator(".status")).toContainText("Parcialmente devuelta");assert.equal(fixture.requests.length,before);
     await receipt.getByRole("button",{name:"Corregir / devolver"}).click();
     const input=page.getByRole("spinbutton",{name:"Cantidad a corregir de Arroz"});await input.fill("9");
     await page.getByRole("textbox",{name:"Motivo",exact:true}).fill("Corrección local");
     await page.evaluate(packets=>window.modalFixture.deliver(packets),fixture.change("purchaseAgain"));
     await expect(page.getByRole("dialog").last()).toContainText("La recepción cambió");await expect(input).toHaveValue("9");
     await page.getByRole("button",{name:"Registrar corrección",exact:true}).click();
     await expect(page.getByRole("dialog").last()).toContainText("Máximo 6");
     assert.equal(fixture.requests.some(r=>r.method==="POST"),false);
    }else{
     await page.getByRole("button",{name:"Cerrar turno",exact:true}).click();
     const input=page.getByRole("textbox",{name:/Efectivo contado|Total contado|Monto contado/});await input.fill("455");
     const before=fixture.requests.length;
     await page.evaluate(packets=>window.modalFixture.deliver(packets),fixture.change("cash"));
     // The report batches live updates for 5 s; include its render margin.
     await expect(page.getByRole("dialog")).toContainText("Tu conteo se conserva",{timeout:10000});await expect(input).toHaveValue("455");
     assert.equal(fixture.requests.length,before);
    }
    assert.deepEqual(errors,[]);assert.deepEqual(fixture.unhandled,[]);
    console.log(`${scenario}: borrador conservado y referencia actualizada`);
   }catch(error){console.log(scenario,await page.locator("body").innerText(),fixture.requests,errors,fixture.unhandled);throw error}
   finally{await page.close()}
  }
 }finally{await browser?.close();await fixture.close()}
});
