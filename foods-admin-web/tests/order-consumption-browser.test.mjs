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
   await page.evaluate(()=>{window.orderFixture.parent=document.querySelector('.order-detail')});
   await detail.getByRole("button",{name:"Agregar productos",exact:true}).click();
   assert.equal(await page.evaluate(()=>window.orderFixture.parent.isConnected),true,"el modal padre permanece montado detrás de la comanda");
   await expect(page.locator('.order-detail')).toBeHidden();
   await expect(page.locator('.modal-backdrop')).toBeHidden();
   await expect(page.getByRole('dialog')).toHaveCount(1);
   await expect(page.locator('.cmd-shell')).toBeVisible();
   // Preserve the previous exit: closing an empty comanda returns to the list/floor.
   await page.locator('.cmd-shell').getByRole('button',{name:'Cerrar comanda y volver al salón',exact:true}).click();
   await expect(page.getByRole('dialog')).toHaveCount(0);
   if(route==='/orders')await page.getByRole('button',{name:'Ver detalle de 04',exact:true}).click();
   else await page.getByRole('button',{name:/Mesa 04,/}).click();
   await page.evaluate(()=>{window.orderFixture.parent=document.querySelector('.order-detail')});
   await detail.getByRole('button',{name:'Agregar productos',exact:true}).click();
   await expect(page.locator('.order-detail')).toBeHidden();
   await page.getByRole("button",{name:`Agregar Lomo saltado de prueba`,exact:true}).click();
   if(width===390)await page.getByRole("button",{name:/Ver comanda:/}).click();
   const sent=page.waitForResponse(response=>response.url().endsWith("/items")&&response.request().method()==="POST");
   await page.getByRole("button",{name:"Agregar y enviar a cocina",exact:true}).click();await sent;
   await expect(detail.locator('.order-detail-line').filter({hasText:"Lomo saltado de prueba"})).toBeVisible({timeout:3000});
   await expect(detail.locator(".modal-summary-total")).toHaveText("Saldo pendienteS/ 55.00");
   assert.equal(await page.evaluate(()=>document.querySelector('.order-detail')===window.orderFixture.parent),true,"se actualiza el mismo modal padre");
   assert.equal(fixture.requests.filter(r=>r.method==="POST").length,1,"una sola escritura");
   assert.equal(fixture.requests.filter(r=>r.path==="/api/admin/orders/preview-order"&&r.method==="GET").length,1,"la respuesta del envío actualiza el detalle sin otro GET");
   if(route==="/orders")assert.equal(fixture.requests.filter(r=>r.path==="/api/admin/orders"&&r.method==="GET").length,1,"la fila y el total cambian desde la respuesta sin otro GET de la página");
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

test("mozo confirma entrega y cierra cuenta en el mismo modal sin GET de detalle",{skip:process.env.FUDIA_WAITER_BROWSER!=="1",timeout:90000},async()=>{
 const fixture=await orderConsumptionFixture();let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const route of ['/orders','/salon']){
   fixture.reset();const page=await browser.newPage({viewport:{width:390,height:900}});page.setDefaultTimeout(10000);
   try{
    await page.goto(fixture.origin+route);
    if(route==='/orders')await page.getByRole('button',{name:'Ver detalle de 04',exact:true}).click();
    else await page.getByRole('button',{name:/Mesa 04,/}).click();
    await page.evaluate(()=>{window.orderFixture.parent=document.querySelector('.order-detail')});
    await page.evaluate(packet=>window.orderFixture.deliver(packet),fixture.ready());
    const detail=page.getByRole('dialog');
    await detail.getByRole('button',{name:'Confirmar entrega',exact:true}).click();
    await detail.getByRole('button',{name:'Cerrar cuenta',exact:true}).click();
    await expect(detail.getByRole('link',{name:'Cobrar saldo',exact:true})).toBeVisible();
    assert.equal(await page.evaluate(()=>document.querySelector('.order-detail')===window.orderFixture.parent),true);
    assert.equal(fixture.requests.filter(r=>r.path==='/api/admin/orders/preview-order'&&r.method==='GET').length,1);
    assert.equal(fixture.requests.filter(r=>r.method==='PATCH').length,1);
    assert.equal(fixture.requests.filter(r=>r.path.endsWith('/bill/close')&&r.method==='POST').length,1);
    console.log(JSON.stringify({scenario:4,route,sameModal:true,detailReadsAfterWrites:0}));
   }finally{await page.close()}
  }
 }finally{await browser?.close();await fixture.close()}
});

test('editar una comanda conserva la salida al plano al cancelar y guardar',{skip:process.env.FUDIA_ORDER_BROWSER!=='1',timeout:90000},async()=>{
 const fixture=await orderConsumptionFixture();let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const width of [1440,390]){
   fixture.reset();fixture.editable();const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
   try{
    await page.goto(fixture.origin+'/salon');
    const table=page.getByRole('button',{name:/Mesa 04,/});
    await table.click();await page.getByRole('button',{name:'Editar comanda',exact:true}).click();
    await expect(page.locator('.order-detail')).toBeHidden();
    await page.getByRole('button',{name:'Cerrar comanda y volver al salón',exact:true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);await expect(table).toBeVisible();
    await table.click();await page.getByRole('button',{name:'Editar comanda',exact:true}).click();
    await page.getByRole('button',{name:'Agregar Lomo saltado de prueba',exact:true}).click();
    if(width===390)await page.getByRole('button',{name:/Ver comanda:/}).click();
    await page.getByRole('button',{name:'Guardar',exact:true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(()=>page.evaluate(()=>window.orderFixture.feedback?.title)).toBe('Comanda actualizada');
    assert.equal(fixture.requests.filter(request=>request.method==='PATCH').length,1);
    console.log(`editar ${width}px: cancelar y guardar vuelven al plano`);
   }finally{await page.close()}
  }
 }finally{await browser?.close();await fixture.close()}
});

test("comanda conserva el borrador ante cambio remoto y error; doble clic y reintento usan un solo intento",{skip:process.env.FUDIA_ORDER_BROWSER!=="1",timeout:120000},async()=>{
 const fixture=await orderConsumptionFixture();let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  const page=await browser.newPage({viewport:{width:390,height:900}});page.setDefaultTimeout(10000);
  await page.goto(fixture.origin+'/orders');
  await page.getByRole('button',{name:'Ver detalle de 04',exact:true}).click();
  await page.evaluate(()=>{window.orderFixture.parent=document.querySelector('.order-detail')});
  await page.getByRole('dialog').getByRole('button',{name:'Agregar productos',exact:true}).click();
  await page.getByRole('button',{name:'Agregar Lomo saltado de prueba',exact:true}).click();
  await page.getByRole('button',{name:/Ver comanda:/}).click();
  await page.evaluate(packet=>window.orderFixture.deliver(packet),fixture.external());
  await expect(page.getByText('El pedido cambió en otro dispositivo', {exact:true})).toBeVisible();
  const child=page.getByRole('dialog');
  await expect(child.locator('.cmd-line').filter({hasText:'Lomo saltado de prueba'})).toBeVisible();
  fixture.fail();
  await child.getByRole('button',{name:'Agregar y enviar a cocina',exact:true}).evaluate(button=>{button.click();button.click()});
  await expect.poll(()=>page.evaluate(()=>window.orderFixture.feedback?.title)).toBe('No se pudieron agregar los productos');
  assert.equal(fixture.requests.filter(r=>r.method==='POST').length,1,'el doble clic no duplica el envío');
  assert.equal(await page.evaluate(()=>window.orderFixture.parent.isConnected),true);
  await expect(child.locator('.cmd-line').filter({hasText:'Lomo saltado de prueba'})).toBeVisible();
  await child.getByRole('button',{name:'Agregar y enviar a cocina',exact:true}).click();
  await expect(page.getByRole('dialog').locator('.order-detail-line').filter({hasText:'Lomo saltado de prueba'})).toBeVisible();
  const writes=fixture.requests.filter(r=>r.method==='POST');
  assert.equal(writes.length,2);assert.equal(writes[0].requestKey,writes[1].requestKey,'el reintento conserva la clave de la ronda');
  assert.equal(await page.evaluate(()=>document.querySelector('.order-detail')===window.orderFixture.parent),true);
 }finally{await browser?.close();await fixture.close()}
});
