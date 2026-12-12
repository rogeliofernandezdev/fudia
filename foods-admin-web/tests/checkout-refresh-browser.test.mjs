import test from "node:test";
import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {chromium,expect} from "@playwright/test";
import {modalSyncFixture} from "./helpers/modal-sync-fixture.mjs";

test("cobro agrupa rondas iguales y conserva el borrador durante relecturas y cambios en vivo",{skip:process.env.FUDIA_CHECKOUT_BROWSER!=="1",timeout:180000},async()=>{
 const fixture=await modalSyncFixture({checkout:true});let browser;
 const out=resolve(".cache/checkout-refresh");mkdirSync(out,{recursive:true});
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const width of [1440,390]){
   fixture.reset();const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"}),errors=[];
   page.on("pageerror",error=>errors.push(error.message));
   try{
    await page.goto(fixture.origin+"/pos");
    await page.getByRole("button",{name:/^Cobrar PED/}).click();
    const reference=page.getByRole("textbox",{name:"Número de operación"});await reference.fill("Referencia conservada");
    const scope=page.getByRole("combobox",{name:"Qué desea pagar"});await scope.selectOption("items");
    const potato=page.getByRole("checkbox",{name:"Seleccionar Papa a la huancaína",exact:true});
    await expect(potato).toHaveCount(1);await expect(page.locator(".pos-item-choice")).toHaveCount(2);
    const counter=page.getByRole("group",{name:"Cantidad a pagar de Papa a la huancaína",exact:true});
    await expect(counter.locator("output")).toHaveText("2");await potato.check();
    await expect(page.locator(".pos-checkout-due strong")).toHaveText("S/ 10.00");
    const before=fixture.requests.length;
    await page.evaluate(()=>{window.checkoutForm=document.querySelector(".pos-checkout");window.checkoutReference=document.querySelector('input[name="reference"]');});
    // Una relectura lenta debe conservar los mismos nodos y el estado durante la petición.
    let release;const blocked=new Promise(done=>{release=done});
    await page.route("**/api/admin/pos/orders/order",async route=>{await blocked;await route.continue()});
    await page.evaluate(()=>{window.checkoutRefresh=window.modalFixture.refresh([["pos-order","order"]]);});
    const preserved=()=>page.evaluate(()=>window.checkoutForm===document.querySelector(".pos-checkout")&&window.checkoutReference===document.querySelector('input[name="reference"]'));
    try{await expect.poll(()=>page.evaluate(()=>window.modalFixture.client.isFetching({queryKey:["pos-order","order"]}))).toBe(1);assert.equal(await preserved(),true);await expect(reference).toHaveValue("Referencia conservada");await expect(potato).toBeChecked();}
    finally{release()}
    await page.evaluate(()=>window.checkoutRefresh);await page.unroute("**/api/admin/pos/orders/order");
    assert.equal(await preserved(),true);assert.equal(fixture.requests.length,before+1,"una sola lectura autoritativa");
    const loaded=fixture.requests.length;
    await page.clock.install();await page.clock.fastForward(300000);
    await page.evaluate(()=>window.modalFixture.live.onConnected(false));await page.clock.fastForward(300000);
    await page.evaluate(()=>window.modalFixture.live.onConnected(true));
    assert.equal(fixture.requests.length,loaded,"diez minutos y reconexión sin polling");
    await page.evaluate(packets=>window.modalFixture.deliver(packets),fixture.change("checkout"));
    await expect(page.getByRole("dialog")).toContainText("El saldo del pedido cambió");
    await expect(page.getByRole("dialog")).toContainText("Revisa las cantidades: no pueden superar lo pendiente.");
    await expect(reference).toHaveValue("Referencia conservada");await expect(scope).toHaveValue("items");
    await expect(page.getByRole("button",{name:"Cobrar",exact:true})).toBeDisabled();
    await potato.uncheck();await potato.check();await expect(counter.locator("output")).toHaveText("1");
    await expect(page.locator(".pos-checkout-due strong")).toHaveText("S/ 5.00");
    await expect(page.getByRole("button",{name:"Cobrar",exact:true})).toBeEnabled();
    assert.equal(fixture.requests.length,loaded,"DTO y selección no realizan GET");
    const metrics=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,touch:[...document.querySelectorAll(".pos-item-checkbox,.pos-item-quantity")].every(el=>el.getBoundingClientRect().height>=44)}));
    assert.equal(metrics.overflow,false);assert.equal(metrics.touch,true);assert.equal(await preserved(),true);
    await page.screenshot({path:resolve(out,`checkout-${width}.png`),fullPage:true});
    assert.deepEqual(errors,[]);assert.deepEqual(fixture.unhandled,[]);assert.equal(fixture.requests.some(request=>request.method!=="GET"),false);
    console.log(JSON.stringify({width,groupedRows:2,backgroundReads:1,periodicReads:0,draftPreserved:true,...metrics}));
   }finally{await page.close()}
  }
 }finally{await browser?.close();await fixture.close()}
});
