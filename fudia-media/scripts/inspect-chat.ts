import {expect} from '@playwright/test';
import {launch} from '../automation/playwright/helpers/session';
import {env, p, save, log, redact} from '../automation/lib';

async function main() {
  const browser = await launch();
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, locale: 'es-PE'});
  const page = await context.newPage();
  try {
    await page.goto(env('FUDIA_DEMO_TABLE_QR_URL'));
    await expect(page.getByRole('heading', {name: env('FUDIA_DEMO_ORGANIZATION_NAME'), exact: true})).toBeVisible();
    const before = await page.getByRole('log').getByRole('article', {name: 'Mensaje del restaurante'}).count();
    await page.getByLabel('Escribe un mensaje', {exact: true}).fill(`¿Tienen ${env('FUDIA_DEMO_PRODUCT_NAME')} disponible?`);
    await page.getByRole('button', {name: 'Enviar mensaje', exact: true}).click();
    await expect.poll(async () => Boolean(await page.getByRole('alert').filter({hasText: /\S/}).count()) || (await page.getByRole('log').getByRole('article', {name: 'Mensaje del restaurante'}).count()) > before, {timeout: 60000}).toBe(true);
    await expect(page.getByText('El restaurante está respondiendo', {exact: true})).toHaveCount(0, {timeout: 60000});
    const alerts = await page.getByRole('alert').filter({hasText: /\S/}).allTextContents();
    const replies = await page.getByRole('log').getByRole('article', {name: 'Mensaje del restaurante'}).allTextContents();
    await page.screenshot({path: p('.cache/chat-diagnostic.png')});
    await save(p('.cache/chat-diagnostic.json'), {checkedAt: new Date().toISOString(), alerts, replies});
    log('assistant_diagnosed', {alerts: alerts.map(redact), responseCount: replies.length, passed: alerts.length === 0 && replies.length > before});
  } finally {await context.close(); await browser.close();}
}
main().catch(async error => {await save(p('.cache/chat-diagnostic-error.json'), {message: redact(error instanceof Error ? error.message : String(error))}); log('assistant_diagnostic_failed'); process.exitCode = 1;});
