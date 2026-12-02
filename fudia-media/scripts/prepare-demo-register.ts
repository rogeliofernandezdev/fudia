import {expect} from '@playwright/test';
import {launch, authenticated, checkScope} from '../automation/playwright/helpers/session';
import {demoConfig} from '../automation/config';
import {env, p, save, log, redact} from '../automation/lib';

async function main() {
  const config = demoConfig(true);
  const name = env('FUDIA_DEMO_CASH_REGISTER_NAME');
  if (!name || !/demostraci[oó]n/i.test(name)) throw new Error('explicit_demonstration_register_name_required');
  const browser = await launch();
  const context = await authenticated(browser, 'cashier');
  try {
    const read = async () => {
      await checkScope(context, config);
      const response = await context.request.get('/api/admin/cash-registers');
      if (!response.ok()) throw new Error('cash_register_preflight_failed');
      const data = await response.json() as {items: {id: string; name: string; active: boolean; openShift?: unknown}[]};
      const matches = data.items.filter(item => item.name === name);
      if (matches.length > 1) throw new Error('duplicate_demo_register');
      return matches[0];
    };
    let register = await read();
    let created = false;
    if (!register) {
      const page = await context.newPage();
      await page.goto('/cash');
      await expect(page.getByRole('heading', {name: 'Caja y turnos', exact: true})).toBeVisible();
      await page.getByRole('button', {name: 'Registrar caja', exact: true}).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Nombre de la caja', {exact: true}).fill(name);
      await dialog.getByRole('button', {name: 'Guardar', exact: true}).click();
      await expect.poll(async () => {register = await read(); return Boolean(register);}, {timeout: 30000}).toBe(true);
      created = true;
    }
    if (!register?.active) throw new Error('demo_cash_register_inactive');
    if (register.openShift) throw new Error('demo_cash_register_already_open_reconcile_before_capture');
    await save(p('.cache/demo-register-preparation.json'), {preparedAt: new Date().toISOString(), created, registerId: register.id, registerName: register.name, organizationId: config.organizationId, locationId: config.locationId});
    log('demonstration_register_prepared', {name, created, opened: false});
  } finally {await context.close(); await browser.close();}
}
main().catch(async error => {await save(p('.cache/demo-register-error.json'), {message: redact(error instanceof Error ? error.message : String(error))}); log('demo_register_preparation_failed'); process.exitCode = 1;});
