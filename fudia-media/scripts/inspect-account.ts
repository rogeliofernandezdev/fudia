import {request} from '@playwright/test';
import {env, requireEnv, p, save, log, redact} from '../automation/lib';

async function inspectAccount() {
  requireEnv('FUDIA_BASE_URL', 'FUDIA_DEMO_ADMIN_EMAIL', 'FUDIA_DEMO_ADMIN_PASSWORD');
  const context = await request.newContext({baseURL: env('FUDIA_BASE_URL'), timeout: 30000});
  try {
    const login = await context.post('/api/session', {data: {email: env('FUDIA_DEMO_ADMIN_EMAIL'), password: env('FUDIA_DEMO_ADMIN_PASSWORD')}});
    if (!login.ok()) throw new Error(`authentication_failed_${login.status()}`);
    const session = await context.get('/api/admin/context');
    if (!session.ok()) throw new Error(`context_failed_${session.status()}`);
    const account = await session.json() as {user: {platformAdmin: boolean}; organization: {id: string; name: string}; location: {id: string; name: string}; permissions: string[]};
    if (account.organization?.name?.trim().toLocaleLowerCase('es') !== env('FUDIA_DEMO_ORGANIZATION_NAME').toLocaleLowerCase('es')) throw new Error('requested_restaurant_scope_mismatch');
    await save(p('.cache/account-context.json'), account);
    const reads: Record<string, {status: number; data?: unknown}> = {};
    for (const [id, route] of [
      ['tables', '/api/admin/tables?page=1&pageSize=100'],
      ['floor', '/api/admin/orders/floor'],
      ['products', '/api/admin/products?page=1&pageSize=100'],
      ['cash', '/api/admin/cash-shifts/current'],
    ]) {
      const response = await context.get(route!);
      reads[id!] = {status: response.status(), ...(response.ok() ? {data: await response.json()} : {})};
    }
    await save(p('.cache/account-inspection.json'), {inspectedAt: new Date().toISOString(), account, reads});
    const tables = reads.tables?.data as {items?: {name: string; active: boolean; qrEnabled: boolean}[]} | undefined;
    const products = reads.products?.data as {items?: {name: string; active?: boolean}[]} | undefined;
    const floor = reads.floor?.data as {items?: {name: string; order: unknown}[]} | undefined;
    const cash = reads.cash?.data as {shift?: unknown} | undefined;
    log('account_inspected', {
      restaurant: account.organization.name, location: account.location?.name,
      platformAdmin: account.user.platformAdmin, permissions: account.permissions,
      readStatus: Object.fromEntries(Object.entries(reads).map(([key, value]) => [key, value.status])),
      tableCount: tables?.items?.length, freeTableCount: floor?.items?.filter(t => !t.order).length,
      productCount: products?.items?.length, productNames: products?.items?.map(item => item.name),
      cashShiftOpen: Boolean(cash?.shift),
    });
  } finally {await context.dispose();}
}
inspectAccount().catch(async error => {
  await save(p('.cache/account-inspection-error.json'), {message: redact(error instanceof Error ? error.message : String(error))});
  log('account_inspection_failed', {code: 'see_private_account_inspection_error'});
  process.exitCode = 1;
});
