import test from "node:test";
import assert from "node:assert/strict";
import {chromium,expect} from "@playwright/test";
import {modalSyncFixture} from "./helpers/modal-sync-fixture.mjs";

test("caja y central muestran conexión real, conservan datos y no consultan por cambios de red",{skip:process.env.FUDIA_CONNECTION_BROWSER!=="1",timeout:180000},async()=>{
 const fixture=await modalSyncFixture();let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const width of [390,1440])for(const route of ['cash','partner']){
   fixture.reset();const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),errors=[];
   page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
   try{
    await page.goto(fixture.origin+'/'+route);
    const state=label=>page.getByRole('status',{name:'Actualizaciones: '+label,exact:true});
    await expect(state('En vivo')).toBeVisible();const initial=fixture.requests.length;
    await page.evaluate(()=>window.modalFixture.live.onConnected(false));await expect(state('Reconectando')).toBeVisible();
    await context.setOffline(true);await expect(state('Sin conexión')).toBeVisible();
    await context.setOffline(false);await expect(state('Reconectando')).toBeVisible();
    await page.evaluate(()=>window.modalFixture.live.onConnected(true));await expect(state('En vivo')).toBeVisible();
    assert.equal(fixture.requests.length,initial,'offline/online y conexión del canal no releen datos');
    const target=route==='cash'?'/api/admin/cash-registers':'/api/delivery-partner/panel';
    await page.route('**'+target,request=>request.fulfill({status:503,contentType:'application/json',body:'{"code":"unavailable","message":"Fallo sintético de consulta"}'}));
    await page.evaluate(key=>window.modalFixture.refresh([[key]]),route==='cash'?'cash-registers':'delivery-partner-panel');
    await expect(state('Error de consulta')).toBeVisible();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
    console.log(JSON.stringify({route,width,connectionReads:0,distinguishesApiFailure:true}));
   }finally{await context.close()}
  }
 }finally{await browser?.close();await fixture.close()}
});
