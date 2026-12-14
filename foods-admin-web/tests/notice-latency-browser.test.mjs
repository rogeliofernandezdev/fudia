import test from "node:test";
import assert from "node:assert/strict";
import {chromium,expect} from "@playwright/test";
import {noticeRuntimeFixture} from "./helpers/notice-runtime-fixture.mjs";

test("Firestore muestra pedido nuevo, listo y llamado en campana y toast sin esperar temporizadores",{skip:process.env.FUDIA_NOTICE_LATENCY_BROWSER!=="1",timeout:90000},async()=>{
 const fixture=await noticeRuntimeFixture({firestore:true});let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const width of [390,1440]){
   const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),errors=[];
   page.on("pageerror",error=>errors.push(error.message));
   try{
    await page.goto(fixture.origin);
    await page.getByRole("button",{name:/^Avisos: \d+ sin leer$/}).waitFor();
    await page.waitForFunction(()=>window.noticeFixture.snapshots.size===2);
    // Only allow a frame for Query's zero-delay notification and React render;
    // the old 200 ms batching timer cannot run.
    const now=new Date();await page.clock.install({time:now});await page.clock.pauseAt(now);
    const reads=fixture.requests.filter(r=>r.method==="GET"&&r.path==="/api/admin/notices").length;
    for(const [kind,title]of [["table_order","Nuevo pedido de Mesa Terraza"],["order_ready","Pedido listo para entregar"],["assistance_requested","Mesa Terraza solicita al mozo"]]){
     const next=fixture.emit(kind,title);
     await page.evaluate(async packets=>{await window.noticeFixture.deliver(packets)},next.packets);
     await page.clock.runFor(32);
     await expect(page.getByRole("button",{name:`Avisos: ${next.unread} sin leer`,exact:true})).toBeVisible();
     await expect(page.getByRole("region",{name:"Aviso nuevo",exact:true})).toContainText(kind==="order_ready"?"Por entregar":title);
     // Duplicate delivery must not refresh the feed over HTTP.
     await page.evaluate(packets=>window.noticeFixture.deliver(packets),next.packets);
    }
    assert.equal(fixture.requests.filter(r=>r.method==="GET"&&r.path==="/api/admin/notices").length,reads);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({width,alerts:3,renderBudgetMs:32,additionalFeedReads:0}));
   }finally{await context.close()}
  }
 }finally{await browser?.close();await fixture.close()}
});
