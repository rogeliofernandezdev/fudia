import test from "node:test";
import assert from "node:assert/strict";
import {chromium,expect} from "@playwright/test";
import {modalSyncFixture} from "./helpers/modal-sync-fixture.mjs";

test("centrales y vinculación WhatsApp reciben DTO sin polling y conservan el formulario",{skip:process.env.FUDIA_EXTERNAL_LIVE_BROWSER!=="1",timeout:180000},async()=>{
 const fixture=await modalSyncFixture();let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const width of [1440,390])for(const route of ['partner','whatsapp']){
   fixture.reset();const page=await browser.newPage({viewport:{width,height:900}});const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   try{
    await page.goto(fixture.origin+'/'+route);
    if(route==='partner')await expect(page.getByText(/Central (sintética|actualizada por Firestore)/).first()).toBeVisible();
    else{
     await page.getByRole('textbox',{name:'Nombre visible',exact:true}).fill('Mi nombre sin guardar');
     await page.getByRole('button',{name:'Vincular WhatsApp',exact:true}).click();
     await expect(page.getByRole('img',{name:'QR privado para vincular WhatsApp'})).toBeVisible();
     assert.equal(fixture.requests.filter(r=>r.method==='POST').length,1,'iniciar no agrega un GET');
     await page.evaluate(p=>window.modalFixture.deliver(p),fixture.change('qr'));
     await expect(page.getByRole('textbox',{name:'Nombre visible',exact:true})).toHaveValue('Mi nombre sin guardar');
    }
    const loaded=fixture.requests.length;
    await page.clock.install();await page.clock.fastForward(300000);
    await page.evaluate(()=>window.modalFixture.live.onConnected(false));await page.clock.fastForward(300000);
    await page.evaluate(()=>window.modalFixture.live.onConnected(true));
    await page.waitForTimeout(150);
    assert.equal(fixture.requests.length,loaded,'diez minutos y reconexión sin lecturas de pantalla');
    await page.evaluate(p=>window.modalFixture.deliver(p),fixture.change(route==='partner'?'partner':'linked'));
    if(route==='partner')await expect(page.getByText('Central actualizada por Firestore').first()).toBeVisible();
    else{
     await expect(page.getByRole('status').filter({hasText:'Conectado'})).toContainText('+51999999999');
     await expect(page.getByRole('textbox',{name:'Nombre visible',exact:true})).toHaveValue('Mi nombre sin guardar');
     await expect(page.getByRole('img',{name:'QR privado para vincular WhatsApp'})).toHaveCount(0);
     assert.equal(fixture.requests.filter(r=>r.method==='POST').length,1);
    }
    assert.equal(fixture.requests.length,loaded,'el DTO se aplica desde memoria sin GET');
    assert.deepEqual(errors,[]);assert.deepEqual(fixture.unhandled,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    console.log(JSON.stringify({route,width,initialRequests:loaded,periodicReads:0,dtoReads:0}));
   }finally{await page.close()}
  }
 }finally{await browser?.close();await fixture.close()}
});

test("central vacía recibe su primera oferta sin GET ni listener por pedido",{skip:process.env.FUDIA_PARTNER_EMPTY_BROWSER!=="1",timeout:120000},async()=>{
 const fixture=await modalSyncFixture();let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const width of [390,1440]){
   fixture.reset();const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   try{
    await page.goto(fixture.origin+'/partner');
    await expect(page.getByText('Central sintética').first()).toBeVisible();
    await expect(page.getByText('PED-PRUEBA',{exact:true})).toHaveCount(0);
    const reads=fixture.requests.length,sinks=await page.evaluate(()=>window.modalFixture.sinks.size);
    const packets=fixture.change('partner-order').map(packet=>({...packet,data:{...packet.data,topics:['delivery-partner']}}));
    await page.evaluate(p=>window.modalFixture.deliver(p),packets);
    await expect(page.getByRole('button',{name:/Ver pedido PED-PRUEBA/})).toBeVisible();
    assert.equal(fixture.requests.length,reads,'la fuente vacía ya estaba observada');
    assert.equal(await page.evaluate(()=>window.modalFixture.sinks.size),sinks,'sin suscripción por pedido');
    assert.deepEqual(errors,[]);assert.deepEqual(fixture.unhandled,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    console.log(JSON.stringify({width,readsOnArrival:0,newListeners:0}));
   }finally{await page.close()}
  }
 }finally{await browser?.close();await fixture.close()}
});
