import {expect, type BrowserContext, type Page} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {z} from 'zod';
import {authenticated, checkScope, launch} from '../helpers/session';
import {capture} from '../helpers/capture';
import {demoConfig} from '../../config';
import {env, requireEnv, hashFile, p, save, log} from '../../lib';
import type {Role} from '../../../src/config/types';

const orderSchema = z.object({id: z.string(), tableId: z.string(), status: z.string(), total: z.string(), remainingAmount: z.string().optional(), completedAt: z.string().optional(), billClosedAt: z.string().optional(), items: z.array(z.object({productId: z.string(), name: z.string(), qty: z.string(), unitPrice: z.string()})).optional()});
type Order = z.infer<typeof orderSchema>;
async function read(context: BrowserContext, endpoint: string) {
  const response = await context.request.get(endpoint);
  if (!response.ok()) throw new Error('business_read_failed');
  return response.json() as Promise<unknown>;
}
async function orderState(context: BrowserContext, id: string, assertion: (order: Order) => boolean) {
  let order: Order | undefined;
  await expect.poll(async () => {
    order = orderSchema.parse(await read(context, `/api/admin/orders/${encodeURIComponent(id)}`));
    return assertion(order);
  }, {timeout: 45000, intervals: [500, 1000, 2000]}).toBe(true);
  return order!;
}
async function detail(page: Page, table: string) {
  await page.goto('/orders');
  await page.getByLabel('Buscar pedidos', {exact: true}).fill(table);
  await page.getByRole('button', {name: `Ver detalle de ${table}`, exact: true}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

export async function tableService() {
  const config = demoConfig(true);
  requireEnv('FUDIA_DEMO_TABLE_QR_URL', 'FUDIA_DEMO_TABLE_NAME', 'FUDIA_DEMO_PRODUCT_NAME');
  const tableName = env('FUDIA_DEMO_TABLE_NAME'), runId = String(Date.now());
  const browser = await launch();
  const contexts: BrowserContext[] = [];
  const pages: Partial<Record<Role, Page>> = {};
  const recordingDir = p('.cache/quarantine/recordings', runId);
  await mkdir(recordingDir, {recursive: true});
  const flowHash = await hashFile(p('automation/playwright/flows/table-service.ts'));
  const shots: string[] = [];
  const snap = async (role: Role, id: string, state: string) => {
    await capture(pages[role]!, {id, role, flow: 'table-service', runId, flowHash, state}); shots.push(id);
  };
  let orderId = '';
  try {
    const admin = await authenticated(browser, 'admin'); contexts.push(admin);
    const tables = z.object({items: z.array(z.object({id: z.string(), name: z.string(), qrToken: z.string(), qrEnabled: z.boolean(), active: z.boolean(), serviceType: z.string()}))}).parse(await read(admin, `/api/admin/tables?q=${encodeURIComponent(tableName)}&page=1&pageSize=100`));
    const table = tables.items.find(t => t.name === tableName && t.active && t.qrEnabled && t.serviceType === 'table');
    if (!table) throw new Error('dedicated_demo_table_missing');
    const qr = new URL(env('FUDIA_DEMO_TABLE_QR_URL'));
    if (qr.origin !== config.baseURL || !qr.pathname.split('/').includes(table.qrToken)) throw new Error('qr_does_not_belong_to_demo_table');
    const floor = z.object({items: z.array(z.object({id: z.string(), order: z.unknown().nullable()}))}).parse(await read(admin, '/api/admin/orders/floor'));
    const floorTable = floor.items.find(t => t.id === table.id);
    if (!floorTable || floorTable.order) throw new Error('demo_table_not_reset_no_automatic_delete');
    for (const role of ['waiter', 'kitchen', 'cashier'] as const) {
      const context = await authenticated(browser, role, role === 'waiter', recordingDir);
      contexts.push(context); pages[role] = await context.newPage();
    }
    const customer = await browser.newContext({baseURL: config.baseURL, viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, locale: 'es-PE', recordVideo: {dir: recordingDir, size: {width: 390, height: 844}}});
    contexts.push(customer); pages.customer = await customer.newPage();
    // The public capability was checked against the authenticated table before any visit.
    await customer.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && (url.origin !== config.baseURL || !url.pathname.startsWith(`/api/public/chat/${encodeURIComponent(table.qrToken)}/`))) return route.abort('blockedbyclient');
      await route.continue();
    });
    const client = pages.customer;
    await client.goto(qr.href);
    await expect(client.getByRole('heading', {name: config.organizationName, exact: true})).toBeVisible();
    const stateResponse = await customer.request.post(`/api/public/chat/${encodeURIComponent(table.qrToken)}/state`, {data: {}});
    if (!stateResponse.ok()) throw new Error('customer_context_unavailable');
    const state = z.object({active: z.boolean(), context: z.object({organizationName: z.string(), locationName: z.string(), name: z.string()}), cart: z.object({items: z.array(z.unknown())})}).parse(await stateResponse.json());
    if (!state.active || state.context.organizationName !== config.organizationName || state.context.locationName !== config.locationName || state.context.name !== tableName || state.cart.items.length) throw new Error('customer_scope_or_cart_mismatch');
    const chatLog = client.getByRole('log');
    const before = await chatLog.getByRole('article', {name: 'Mensaje del restaurante'}).count();
    await client.getByLabel('Escribe un mensaje', {exact: true}).fill('¿Qué platos tienen disponibles en la carta?');
    await client.getByRole('button', {name: 'Enviar mensaje', exact: true}).click();
    await expect.poll(() => chatLog.getByRole('article', {name: 'Mensaje del restaurante'}).count(), {timeout: 60000}).toBeGreaterThan(before);
    await expect(client.getByText('El restaurante está respondiendo', {exact: true})).toHaveCount(0);
    await snap('customer', 'customer-assistant', 'real_assistant_response');
    await client.getByRole('button', {name: 'Carta', exact: true}).click();
    await expect(client.getByRole('region', {name: 'Carta del restaurante'})).toBeVisible();
    const product = env('FUDIA_DEMO_PRODUCT_NAME');
    await expect(client.getByRole('button', {name: `Agregar ${product}`, exact: true})).toBeEnabled();
    await snap('customer', 'customer-menu', 'live_menu_loaded');
    await client.getByRole('button', {name: `Agregar ${product}`, exact: true}).click();
    await client.getByRole('button', {name: /^Mi pedido/}).click();
    await expect(client.getByRole('button', {name: 'Confirmar pedido', exact: true})).toBeEnabled({timeout: 45000});
    await snap('customer', 'customer-cart', 'server_confirmation_ready');
    const beforeOrders = z.object({items: z.array(orderSchema)}).parse(await read(admin, `/api/admin/orders?q=${encodeURIComponent(tableName)}&page=1&pageSize=100`));
    const previousIds = new Set(beforeOrders.items.map(o => o.id));
    await client.getByRole('button', {name: 'Confirmar pedido', exact: true}).click();
    let created: Order | undefined;
    await expect.poll(async () => {
      const list = z.object({items: z.array(orderSchema)}).parse(await read(admin, `/api/admin/orders?q=${encodeURIComponent(tableName)}&page=1&pageSize=100`));
      created = list.items.find(o => o.tableId === table.id && !previousIds.has(o.id));
      return Boolean(created);
    }, {timeout: 60000}).toBe(true);
    orderId = created!.id;
    const original = await orderState(admin, orderId, o => Number(o.total) > 0);
    if (original.items?.length !== 1 || original.items[0]?.name !== product || Number(original.items[0].qty) !== 1 || Math.abs(Number(original.total) - Number(original.items[0].unitPrice)) > .001) throw new Error('order_amount_or_product_mismatch');
    await snap('customer', 'customer-confirmed', 'order_persisted');
    const waiter = pages.waiter!;
    await detail(waiter, tableName);
    await expect(waiter.getByRole('dialog').getByText(product, {exact: true})).toBeVisible();
    await snap('waiter', 'waiter-received', 'same_order_received');
    await waiter.getByRole('dialog').getByRole('button', {name: 'Enviar comanda', exact: true}).click();
    await orderState(admin, orderId, o => o.status === 'confirmado');
    await snap('waiter', 'waiter-sent', 'order_sent_to_kitchen');
    const kitchen = pages.kitchen!;
    await kitchen.goto('/kitchen');
    const ticket = kitchen.getByRole('article').filter({hasText: original.tableId ? tableName.toUpperCase() : tableName});
    await expect(ticket).toHaveCount(1);
    await expect(ticket.getByText(product, {exact: true})).toBeVisible();
    await snap('kitchen', 'kitchen-received', 'same_order_kitchen_received');
    await ticket.getByRole('button', {name: 'Iniciar', exact: true}).click();
    await expect(ticket.getByRole('button', {name: 'Marcar listo', exact: true})).toBeVisible();
    await snap('kitchen', 'kitchen-preparing', 'preparation_started');
    await ticket.getByRole('button', {name: 'Marcar listo', exact: true}).click();
    await orderState(admin, orderId, o => o.status === 'listo');
    await expect(ticket.getByText('Listo para entregar', {exact: true})).toBeVisible();
    await snap('kitchen', 'kitchen-ready', 'preparation_finished');
    await waiter.getByRole('dialog').getByRole('button', {name: 'Confirmar entrega', exact: true}).click();
    await orderState(admin, orderId, o => o.status === 'entregado');
    await snap('waiter', 'waiter-delivered', 'delivery_confirmed');
    await expect(client.getByRole('button', {name: 'Pedir cuenta', exact: true})).toBeVisible({timeout: 45000});
    await client.getByRole('button', {name: 'Pedir cuenta', exact: true}).click();
    await expect(client.getByRole('log')).toContainText(/cuenta/i, {timeout: 45000});
    await snap('customer', 'customer-bill', 'bill_requested');
    await waiter.getByRole('dialog').getByRole('button', {name: 'Cerrar cuenta', exact: true}).click();
    await orderState(admin, orderId, o => Boolean(o.billClosedAt));
    await snap('waiter', 'waiter-bill-closed', 'bill_closed');
    const cashier = pages.cashier!;
    await cashier.goto(`/pos?orderId=${encodeURIComponent(orderId)}`);
    const checkout = cashier.getByRole('dialog');
    await expect(checkout).toBeVisible();
    await snap('cashier', 'checkout-summary', 'same_order_checkout');
    await checkout.getByRole('radio', {name: 'Efectivo', exact: true}).check();
    await checkout.getByRole('button', {name: 'Exacto', exact: true}).click();
    await checkout.getByRole('button', {name: 'Cobrar', exact: true}).click();
    await expect(cashier.getByRole('heading', {name: 'Cobro registrado', exact: true})).toBeVisible();
    const final = await orderState(admin, orderId, o => Number(o.remainingAmount) === 0 && Boolean(o.completedAt));
    if (final.total !== original.total) throw new Error('amount_continuity_mismatch');
    await snap('cashier', 'checkout-confirmed', 'paid_and_completed');
    await save(p('.cache/runs', `${runId}.json`), {runId, result: 'passed', shots, orderId, total: final.total, tableId: table.id, stateContinuity: true, amountContinuity: true, recordingDir});
    log('table_service_passed', {runId, captures: shots.length});
  } catch (error) {
    await save(p('.cache/runs', `${runId}.json`), {runId, result: 'failed', orderId, shots, needsManualReconciliation: Boolean(orderId)});
    // No retry of the workflow: the order might have been persisted already.
    throw error;
  } finally {
    for (const context of contexts) {try {await checkScope(context, config);} catch {/* Customer and expired contexts have no admin session. */} await context.close();}
    await browser.close();
  }
}
