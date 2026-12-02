import {chromium, expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {assertScope} from '../automation/config';
import {env, p, save, log, redact} from '../automation/lib';

async function inspectUI() {
  const browser = await chromium.launch({headless: true});
  const context = await browser.newContext({baseURL: env('FUDIA_BASE_URL'), viewport: {width: 1440, height: 1000}, locale: 'es-PE'});
  try {
    const login = await context.request.post('/api/session', {data: {email: env('FUDIA_DEMO_ADMIN_EMAIL'), password: env('FUDIA_DEMO_ADMIN_PASSWORD')}});
    if (!login.ok()) throw new Error('authentication_failed');
    const response = await context.request.get('/api/admin/context');
    if (!response.ok()) throw new Error('context_unavailable');
    assertScope(await response.json(), {baseURL: env('FUDIA_BASE_URL'), organizationId: env('FUDIA_DEMO_ORGANIZATION_ID'), locationId: env('FUDIA_DEMO_LOCATION_ID'), organizationName: env('FUDIA_DEMO_ORGANIZATION_NAME'), locationName: env('FUDIA_DEMO_LOCATION_NAME')});
    await context.route('**/*', route => ['GET', 'HEAD', 'OPTIONS'].includes(route.request().method()) ? route.continue() : route.abort('blockedbyclient'));
    const page = await context.newPage();
    const results = [];
    await mkdir(p('.cache/read-only-ui'), {recursive: true});
    for (const [id, route, heading, dataPath] of [
      ['tables', '/dining-room', 'Salón', '/api/admin/orders/floor'],
      ['kitchen', '/kitchen', 'Cocina', '/api/admin/kitchen/tickets'],
      ['cash', '/cash', 'Caja y turnos', '/api/admin/cash-registers'],
      ['products', '/products', 'Carta y productos', '/api/admin/products'],
    ]) {
      const loaded = page.waitForResponse(r => r.url().includes(dataPath!) && r.ok());
      await page.goto(route!, {waitUntil: 'domcontentloaded'});
      await loaded;
      await expect(page.getByRole('heading', {name: heading!, exact: true})).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path: p('.cache/read-only-ui', `${id}.png`), fullPage: false});
      results.push({id, heading, loaded: true});
    }
    await save(p('.cache/read-only-ui/inspection.json'), results);
    log('demo_ui_inspected_read_only', {pages: results.length});
  } finally {await context.close(); await browser.close();}
}
inspectUI().catch(async error => {
  await save(p('.cache/read-only-ui/error.json'), {message: redact(error instanceof Error ? error.message : String(error))});
  log('read_only_inspection_failed'); process.exitCode = 1;
});
