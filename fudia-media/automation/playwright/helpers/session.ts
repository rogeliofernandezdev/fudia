import {chromium, expect, type Browser, type BrowserContext} from '@playwright/test';
import type {Role} from '../../../src/config/types';
import {demoConfig, assertScope, type DemoConfig} from '../../config';
import {env, requireEnv} from '../../lib';

export async function launch() {
  return chromium.launch({headless: true, ...(env('MEDIA_BROWSER_EXECUTABLE') ? {executablePath: env('MEDIA_BROWSER_EXECUTABLE')} : {})});
}
export async function checkScope(context: BrowserContext, config: DemoConfig) {
  const result = await context.request.get('/api/admin/context');
  if (!result.ok()) throw new Error('session_context_unavailable');
  assertScope(await result.json(), config);
}
export async function authenticated(browser: Browser, role: Exclude<Role, 'customer'>, mobile = false, recordingDir?: string): Promise<BrowserContext> {
  const config = demoConfig();
  const prefix = `FUDIA_DEMO_${role.toUpperCase()}`;
  requireEnv(`${prefix}_EMAIL`, `${prefix}_PASSWORD`);
  const login = await browser.newContext({baseURL: config.baseURL});
  try {
    const response = await login.request.post('/api/session', {data: {email: env(`${prefix}_EMAIL`), password: env(`${prefix}_PASSWORD`)}});
    if (!response.ok()) throw new Error(`authentication_failed_${role}`);
    await checkScope(login, config);
    // Memory only. No login page, credential input or storage state is recorded.
    const storageState = await login.storageState();
    const viewport = mobile ? {width: 390, height: 844} : {width: 1920, height: 1080};
    const context = await browser.newContext({baseURL: config.baseURL, storageState, viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile, locale: 'es-PE', timezoneId: 'America/Lima', ...(recordingDir ? {recordVideo: {dir: recordingDir, size: viewport}} : {})});
    // Every mutation is re-scoped; platform and cross-origin writes are denied.
    await context.route('**/*', async route => {
      const request = route.request();
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue();
      if (new URL(request.url()).origin !== config.baseURL || new URL(request.url()).pathname.startsWith('/api/platform')) return route.abort('blockedbyclient');
      if (env('FUDIA_ALLOW_DEMO_WRITES') !== 'true') return route.abort('blockedbyclient');
      try {await checkScope(context, config); await route.continue();} catch {await route.abort('blockedbyclient');}
    });
    return context;
  } finally {await login.close();}
}
export async function waitData(context: BrowserContext, endpoint: string) {
  const response = await context.request.get(endpoint);
  expect(response.ok(), 'Lectura real del backend').toBeTruthy();
  return response.json() as Promise<unknown>;
}
