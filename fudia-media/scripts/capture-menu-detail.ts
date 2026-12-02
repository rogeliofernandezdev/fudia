import {expect} from '@playwright/test';
import {launch} from '../automation/playwright/helpers/session';
import {capture} from '../automation/playwright/helpers/capture';
import {demoConfig} from '../automation/config';
import {env, p, hashFile, log} from '../automation/lib';

async function main() {
  const config = demoConfig(), browser = await launch();
  const context = await browser.newContext({baseURL: config.baseURL, viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, locale: 'es-PE'});
  try {
    const qr = new URL(env('FUDIA_DEMO_TABLE_QR_URL'));
    const token = qr.pathname.split('/').at(-1)!;
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      if (['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.continue();
      if (url.origin === config.baseURL && url.pathname.startsWith(`/api/public/chat/${token}/`) && ['session', 'state', 'menu', 'options', 'tracking'].includes(url.pathname.split('/').at(-1)!)) return route.continue();
      return route.abort('blockedbyclient');
    });
    const page = await context.newPage();
    await page.goto(qr.href);
    await expect(page.getByRole('heading', {name: config.organizationName, exact: true})).toBeVisible();
    await page.getByRole('button', {name: 'Carta', exact: true}).click();
    await page.getByLabel('Buscar platos', {exact: true}).fill(env('FUDIA_DEMO_PRODUCT_NAME'));
    await expect(page.getByRole('button', {name: `Agregar ${env('FUDIA_DEMO_PRODUCT_NAME')}`, exact: true})).toBeEnabled();
    await capture(page, {id: 'customer-menu', role: 'customer', flow: 'catalog-read-only', runId: String(Date.now()), flowHash: await hashFile(p('scripts/capture-menu-detail.ts')), state: 'available_product_search_no_order_created'});
    log('menu_detail_captured_read_only');
  } finally {await context.close(); await browser.close();}
}
main().catch(() => {log('menu_detail_capture_failed'); process.exitCode = 1;});
