import test from "node:test";
import assert from "node:assert/strict";
import {chromium,expect} from "@playwright/test";
import {orderConsumptionFixture} from "./helpers/order-consumption-fixture.mjs";

test("Salón muestra la ocupación en vivo y al abrir, incluso después de desmontar la vista",{
  skip:process.env.FUDIA_SALON_LIVE_BROWSER!=="1",timeout:90_000,
},async()=>{
  const fixture=await orderConsumptionFixture({initiallyFree:true});
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
    const observer=await browser.newPage({viewport:{width:390,height:900}});
    const newcomer=await browser.newPage({viewport:{width:1440,height:900}});
    const floorReads=()=>fixture.requests.filter(r=>r.path==="/api/admin/orders/floor");
    const free=page=>page.getByRole("button",{name:/, libre$/});
    const occupied=page=>page.getByRole("button",{name:/, ocupada, pedido/});
    await observer.goto(fixture.origin+"/salon");
    await expect(free(observer)).toBeVisible();

    const snapshotToRenderMs=await observer.evaluate(dto=>new Promise(resolve=>{
      const started=performance.now();
      const updated=new MutationObserver(()=>{
        const occupied=[...document.querySelectorAll(".salon-table.occupied")].some(table=>table.getAttribute("aria-label")?.includes(", ocupada, pedido"));
        if(occupied){updated.disconnect();resolve(Math.round(performance.now()-started))}
      });
      updated.observe(document.querySelector(".salon-grid"),{attributes:true,childList:true,subtree:true});
      window.orderFixture.deliver(dto);
    }),fixture.setOccupied(true));
    await expect(occupied(observer)).toBeVisible();
    assert.equal(floorReads().length,1,"un cambio remoto no genera GET");

    await newcomer.goto(fixture.origin+"/salon");
    await expect(occupied(newcomer)).toBeVisible();
    assert.equal(floorReads().length,2,"la carga inicial recibe el estado vigente");

    await observer.evaluate(()=>window.orderFixture.setVisible(false));
    await expect(occupied(observer)).toHaveCount(0);
    fixture.setOccupied(false);
    await observer.evaluate(()=>window.orderFixture.setVisible(true));
    await expect(free(observer)).toBeVisible();
    assert.equal(floorReads().length,3,"volver a una vista que dejó de escuchar vuelve a consultar una vez");
    console.log(JSON.stringify({salonSnapshotToRenderMs:snapshotToRenderMs,observerExtraGets:0}));
  }finally{
    await browser?.close();
    await fixture.close();
  }
});
