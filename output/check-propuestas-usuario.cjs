const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('../foods-admin-web/node_modules/playwright');
(async () => {
 const filename=process.argv[2] || 'propuestas-usuario.html';
 const fragment = fs.readFileSync(path.join(__dirname, filename), 'utf8');
 const script = fragment.match(/<script>([\s\S]*?)<\/script>/)[1];
 new Function(script);
 if (fragment.includes('\\"') || fragment.includes('\\n')) throw new Error('Escaped fragment');
 const browser = await chromium.launch({ headless: true, channel: 'msedge' });
 const page = await browser.newPage({ colorScheme: 'light' });
 const errors = [];
 page.on('pageerror', error => errors.push(error.message));
 await page.setContent(fragment, { waitUntil: 'domcontentloaded' });
 await page.addStyleTag({ content: 'body { margin:0; color-scheme:light; }' });
 for (const width of [736, 390, 320]) {
  await page.setViewportSize({ width, height:1100 });
  for (let i=0;i<3;i++) {
   await page.locator('[data-variant]').evaluateAll((variants,index)=>variants.forEach((v,n)=>v.hidden=n!==index),i);
   const variant=page.locator('[data-variant]').nth(i);
   const overflow=await variant.evaluate(el=>[...el.querySelectorAll('*')].filter(node=>{
    const r=node.getBoundingClientRect();return r.width && (r.left < -1 || r.right > window.innerWidth+1);
   }).map(el=>el.className));
   if(overflow.length) throw new Error(`${width}/${i} overflow: ${overflow}`);
   await variant.locator('.up-add').click();
   if(await variant.locator('.up-assignment').count()!==2) throw new Error('Add failed');
   await variant.locator('.up-remove').click();
   if(await variant.locator('.up-assignment').count()!==1) throw new Error('Remove failed');
   await variant.locator('.up-eye').click();
   if(await variant.locator('[name=password]').getAttribute('type')!=='text') throw new Error('Password toggle failed');
   await variant.locator('.up-eye').click();
   await variant.locator('[name=fullName]').fill('Ana Morales');
   await variant.locator('[name=email]').fill('ana@example.test');
   await variant.locator('[name=password]').fill('preview-only-123');
   await variant.locator('[type=submit]').click();
   if(!(await variant.locator('.up-result').innerText()).includes('Vista previa')) throw new Error('Submit failed');
   await variant.locator('.up-cancel').click();
   await variant.locator('.up-result').evaluate(el=>el.textContent='');
   if(width!==320) await variant.screenshot({ path:path.join(__dirname,`${path.basename(filename,'.html')}-${i}-${width}.png`) });
  }
 }
 if(errors.length) throw new Error(errors.join('\n'));
 console.log('Three variants checked at 736, 390 and 320 px; add, remove, password and preview submission passed.');
 await browser.close();
})().catch(error=>{console.error(error);process.exitCode=1;});
