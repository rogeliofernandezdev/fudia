// Run against reports-preview.mjs. Isolated browser checks; never uses a real API.
import {chromium} from "@playwright/test";
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";

const out=resolve('.cache/reports-preview');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const checks=[];
try {
 for(const width of [390,1440]) {
  const page=await browser.newPage({viewport:{width,height:1000}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const choose=async()=>{if(width<=1200)await page.getByLabel('Informe',{exact:true}).selectOption('profitability');else await page.getByRole('tab',{name:'Rentabilidad',exact:true}).click()};
  await page.goto('http://127.0.0.1:5197');
  const service=page.getByLabel('Tipo de atención',{exact:true});
  await service.selectOption('delivery');
  assert.deepEqual(await service.locator('option').allTextContents(),['Todos los tipos','Salón','Recojo en local','Delivery']);
  assert.equal(await service.inputValue(),'delivery');
  await page.screenshot({path:resolve(out,`attention-${width}.png`),fullPage:true});
  try { await choose(); } catch(error) { console.error('page errors',errors,'body',await page.locator('body').innerText());await page.screenshot({path:resolve(out,`failure-${width}.png`),fullPage:true});throw error; }
  await page.getByRole('region',{name:'Rentabilidad por producto'}).waitFor();
  assert.equal(await page.locator('main select[aria-label="Local activo"]').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'page overflow');
  assert.equal(await page.locator('img').evaluateAll(images=>images.every(image=>image.complete&&image.naturalWidth>0)),true,'missing image asset');
  if(width===390) {
    const small=await page.locator('button:not([disabled]),select,input:not([type=hidden])').evaluateAll(elements=>elements.filter(element=>{const r=element.getBoundingClientRect();return r.width>0&&r.height>0&&(r.width<44||r.height<44)}).map(element=>({label:element.getAttribute('aria-label')||element.textContent,width:element.getBoundingClientRect().width,height:element.getBoundingClientRect().height})));
    assert.deepEqual(small,[],'touch targets below 44px');
  }
  await page.screenshot({path:resolve(out,`profitability-${width}.png`),fullPage:true});
  await page.getByRole('tab',{name:'Por categoría',exact:true}).click();
  await page.getByRole('region',{name:'Rentabilidad por categoría'}).waitFor();
  await page.getByLabel('Local activo',{exact:true}).selectOption('miraflores');
  await page.getByText('Resultados operativos y financieros de Local Miraflores.',{exact:true}).waitFor();
  await page.getByLabel('Periodo',{exact:true}).selectOption('custom');
  await page.getByLabel('Desde',{exact:true}).fill('2026-12-03');
  await page.getByLabel('Hasta',{exact:true}).fill('2026-12-01');
  assert.equal(await page.getByRole('table').count(),0,'invalid range must not expose report');
  for(const mode of ['empty','error','loading','unknown','long']) {
   await page.goto(`http://127.0.0.1:5197?mode=${mode}`);await choose();
   if(mode==='empty')await page.getByText('Sin ventas para analizar',{exact:true}).waitFor();
   else if(mode==='error')await page.getByText('No pudimos generar el informe',{exact:true}).waitFor();
   else if(mode==='loading')await page.getByLabel('Cargando informe',{exact:true}).waitFor();
   else await page.getByRole('region',{name:'Rentabilidad por producto'}).waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,`${mode}: page overflow`);
   if(mode==='unknown')assert.equal(await page.locator('.report-kpi-grid').getByText('—',{exact:true}).count(),2);
   if(width===390&&mode==='long') {
     const region=page.getByRole('region',{name:'Rentabilidad por producto',exact:true});
     const reachable=await region.evaluate(element=>{element.scrollLeft=element.scrollWidth;const r=element.getBoundingClientRect(),first=element.querySelector('tbody td:first-child').getBoundingClientRect(),last=element.querySelector('thead th:last-child').getBoundingClientRect();const result=first.width<r.width&&last.left>=first.right-1&&last.right<=r.right+1;element.scrollLeft=0;return result});
     assert.equal(reachable,true,'long sticky product hides numeric columns');
   }
   await page.screenshot({path:resolve(out,`profitability-${width}-${mode}.png`),fullPage:true});
  }
  assert.deepEqual(errors,[]);
  checks.push({width,states:['populated','categories','local-switch','invalid-range','empty','error','loading','unknown','long'],pageErrors:errors});
  await page.close();
 }
 await writeFile(resolve(out,'qa.json'),JSON.stringify(checks,null,2));
 console.log(JSON.stringify(checks));
} finally {await browser.close()}
