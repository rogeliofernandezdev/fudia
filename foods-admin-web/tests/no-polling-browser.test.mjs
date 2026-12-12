import test from "node:test";
import assert from "node:assert/strict";
import {chromium,expect} from "@playwright/test";
import {modalSyncFixture} from "./helpers/modal-sync-fixture.mjs";

test("Firestore: cinco minutos conectado y cinco desconectado no consultan la API; los DTO actualizan el modal",{skip:process.env.FUDIA_NO_POLL_BROWSER!=="1",timeout:240000},async()=>{
 const fixture=await modalSyncFixture();let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const [route,kind,expected]of [["customers","customer","Ana actualizada"],["cash","cash","470.00"],["sales","order","10.00"],["pos","order","10.00"],["payments","payment","Asociado"],["purchases","purchase","12"]]){
   fixture.reset();const page=await browser.newPage({viewport:{width:390,height:900},reducedMotion:"reduce"}),errors=[];
   page.on("pageerror",error=>errors.push(error.message));
   try{
    await page.goto(fixture.origin+"/"+route);
    await page.getByRole("button",{name:/^Ver (detalle|turno|el detalle)/}).filter({visible:true}).first().click();
    const dialog=page.getByRole("dialog").last();await expect(dialog).toBeVisible();
    await expect.poll(()=>fixture.requests.some(r=>r.source.includes(route==="customers"?"customers/customer":route==="cash"?"cash-shifts/shift":route==="payments"?"pay-notifications/detected":route==="purchases"?"purchase-orders/purchase":"pos/orders/order"))).toBe(true);
    await page.clock.install();const before=fixture.requests.length;
    await page.clock.fastForward(300000);assert.equal(fixture.requests.length,before,`${route}: cero GET periódicos conectado`);
    await page.evaluate(()=>window.modalFixture.live.onConnected(false));
    await page.clock.fastForward(300000);assert.equal(fixture.requests.length,before,`${route}: cero GET periódicos desconectado`);
    await page.evaluate(()=>window.modalFixture.live.onConnected(true));
    await page.evaluate(packets=>window.modalFixture.deliver(packets),fixture.change(kind));
    await page.clock.fastForward(6000);
    await expect(dialog).toContainText(expected);
    assert.equal(fixture.requests.length,before,`${route}: reconexión y DTO sin GET`);
    assert.deepEqual(errors,[]);assert.deepEqual(fixture.unhandled,[]);
    console.log(`${route}: 10 minutos sin consultas periódicas, reconexión sin GET y modal actualizado por DTO`);
   }catch(error){console.log(route,await page.locator("body").innerText(),fixture.requests,errors);throw error}
   finally{await page.close()}
  }
 }finally{await browser?.close();await fixture.close()}
});
