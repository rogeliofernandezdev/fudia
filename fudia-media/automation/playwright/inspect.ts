import {mkdir} from 'node:fs/promises';
import {launch} from './helpers/session';
import {env, requireEnv, p, save} from '../lib';
export async function inspectDeployment() {
  requireEnv('FUDIA_BASE_URL');
  const origin = new URL(env('FUDIA_BASE_URL')).origin;
  const browser = await launch();
  const results = [];
  try {
    for (const viewport of [{width: 390, height: 844}, {width: 1920, height: 1080}]) {
      const context = await browser.newContext({viewport, locale: 'es-PE'});
      const page = await context.newPage();
      try {
        const response = await page.goto(`${origin}/login`, {waitUntil: 'domcontentloaded', timeout: 60000});
        await page.getByRole('heading', {name: 'Iniciar sesión', exact: true}).waitFor();
        await page.evaluate(() => document.fonts.ready);
        await mkdir(p('.cache/inspection'), {recursive: true});
        await page.screenshot({path: p('.cache/inspection', `login-${viewport.width}.png`), fullPage: false});
        results.push({viewport, reachable: response?.ok(), loginVisible: true, overflow: await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), font: await page.locator('body').evaluate(el => getComputedStyle(el).fontFamily), authenticatedFlows: 'pending'});
      } finally {await context.close();}
    }
    await save(p('manifests/generated/deployment-inspection.json'), {inspectedAt: new Date().toISOString(), results});
    return results;
  } finally {await browser.close();}
}
