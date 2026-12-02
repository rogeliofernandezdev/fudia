import {expect, type BrowserContext, type Page} from '@playwright/test';
import {copyFile, mkdir, stat} from 'node:fs/promises';
import {z} from 'zod';
import {authenticated, checkScope, launch} from '../helpers/session';
import {capture} from '../helpers/capture';
import {demoConfig} from '../../config';
import {env, requireEnv, hashFile, p, save, log, json, exists} from '../../lib';
import type {Role, Capture} from '../../../src/config/types';

const orderSchema = z.object({id: z.string(), code: z.string(), tableId: z.string(), channel: z.string(), status: z.string(), total: z.string(), remainingAmount: z.string().optional(), completedAt: z.string().optional(), billClosedAt: z.string().optional(), items: z.array(z.object({productId: z.string(), name: z.string(), qty: z.string(), unitPrice: z.string()})).optional()});
type Order = z.infer<typeof orderSchema>;
async function read(context: BrowserContext, endpoint: string) {
  const response = await context.request.get(endpoint);
  if (!response.ok()) throw new Error('business_read_failed');
  return response.json() as Promise<unknown>;
}
async function chatState(page: Page, token: string): Promise<unknown> {
  // Use the real browser session so Origin, Fetch Metadata and HttpOnly cookies
  // follow the same security checks as the public chat UI.
  return page.evaluate(async qr => {
    const response = await fetch(`/api/public/chat/${encodeURIComponent(qr)}/state`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'});
    if (!response.ok) throw new Error(`customer_context_unavailable_${response.status}`);
    return response.json();
  }, token);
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
  // Select the known table directly; deployed search does not match its label.
  const target = page.getByRole('button', {name: `Ver detalle de ${table}`, exact: true});
  await expect(target).toHaveCount(1);
  await target.click();
  await expect(page.getByRole('dialog')).toBeVisible();
}
async function collectDemoPayment(cashier: Page, admin: BrowserContext, original: Order, snap: (role: Role, id: string, state: string) => Promise<void>, requireComplete: boolean) {
  const orderId = original.id;
  const before = orderSchema.parse(await read(admin, `/api/admin/orders/${encodeURIComponent(orderId)}`));
  if (Number(before.remainingAmount) !== Number(original.total)) throw new Error('payment_state_requires_reconciliation_no_duplicate_charge');
  await cashier.context().route('**/api/admin/payments', async route => {
    const data = route.request().postDataJSON() as {orderId?: string; amount?: number; fiscal?: unknown};
    if (data.orderId !== orderId || data.fiscal || Number(data.amount) !== Number(original.total)) return route.abort('blockedbyclient');
    await route.fallback();
  });
  await cashier.goto(`/pos?orderId=${encodeURIComponent(orderId)}`);
  const checkout = cashier.getByRole('dialog');
  await expect(checkout).toBeVisible();
  const ownShift = z.object({shift: z.object({id: z.string(), cashRegisterName: z.string()})}).parse(await read(cashier.context(), '/api/admin/cash-shifts/current'));
  if (ownShift.shift.cashRegisterName !== env('FUDIA_DEMO_CASH_REGISTER_NAME')) throw new Error('checkout_demo_shift_mismatch');
  const shiftPicker = checkout.getByRole('combobox', {name: /^Caja para este cobro/});
  await checkout.getByRole('radio', {name: 'Efectivo', exact: true}).check();
  const access = z.object({canChooseShift: z.boolean(), shifts: z.array(z.object({id: z.string()})).optional()}).parse(await read(cashier.context(), '/api/admin/pos/access'));
  if (access.canChooseShift && (access.shifts?.length ?? 0) > 1) {
    await expect(shiftPicker).toBeVisible();
    await shiftPicker.selectOption(ownShift.shift.id);
    await expect(shiftPicker).toHaveValue(ownShift.shift.id);
  }
  await checkout.getByRole('button', {name: 'Exacto', exact: true}).click();
  const noFiscal = checkout.getByRole('tab', {name: 'Sin comprobante', exact: true});
  if (await noFiscal.count()) await noFiscal.click();
  await expect(checkout.getByRole('button', {name: 'Cobrar', exact: true})).toBeEnabled();
  await snap('cashier', 'checkout-summary', 'same_order_checkout');
  await checkout.getByRole('button', {name: 'Cobrar', exact: true}).click();
  await expect(cashier.getByRole('heading', {name: 'Cobro registrado', exact: true})).toBeVisible();
  const final = await orderState(admin, orderId, o => Number(o.remainingAmount) === 0 && (!requireComplete || Boolean(o.completedAt)));
  if (final.total !== original.total) throw new Error('amount_continuity_mismatch');
  await snap('cashier', 'checkout-confirmed', requireComplete ? 'paid_and_completed' : 'payment_recorded_zero_balance');
  return final;
}

async function ensureDemoCashShift(page: Page) {
  const response = await page.context().request.get('/api/admin/cash-shifts/current');
  if (!response.ok()) throw new Error('cash_shift_preflight_failed');
  const current = await response.json() as {shift: {cashRegisterName?: string} | null};
  const registerName = env('FUDIA_DEMO_CASH_REGISTER_NAME');
  if (!registerName) throw new Error('demo_cash_register_name_required');
  if (current.shift) {
    if (current.shift.cashRegisterName !== registerName) throw new Error('demo_user_has_different_cash_shift');
    return false;
  }
  await page.goto('/cash');
  await expect(page.getByRole('heading', {name: 'Caja y turnos', exact: true})).toBeVisible();
  const register = page.getByRole('article').filter({has: page.getByRole('heading', {name: registerName, exact: true})});
  await expect(register).toHaveCount(1);
  await register.getByRole('button', {name: 'Iniciar turno', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Fondo inicial', {exact: true}).fill('0');
  await dialog.getByLabel(/^Observación/).fill('Demostración audiovisual de Fudia; sin efectivo real.');
  await dialog.getByRole('button', {name: 'Iniciar turno', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Turno iniciado', exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Aceptar', exact: true}).click();
  await expect.poll(async () => {
    const next = await page.context().request.get('/api/admin/cash-shifts/current');
    return next.ok() && Boolean((await next.json() as {shift: unknown}).shift);
  }).toBe(true);
  return true;
}

export async function tableService(resumeRunId?: string) {
  const config = demoConfig(true);
  requireEnv('FUDIA_DEMO_TABLE_QR_URL', 'FUDIA_DEMO_TABLE_NAME', 'FUDIA_DEMO_PRODUCT_NAME');
  if (resumeRunId && !/^\d{13}$/.test(resumeRunId)) throw new Error('invalid_capture_run');
  const tableName = env('FUDIA_DEMO_TABLE_NAME'), runId = resumeRunId || String(Date.now());
  const previousRun = resumeRunId ? await json<{result: string; orderId?: string}>(p('.cache/runs', `${runId}.json`)) : undefined;
  if (previousRun && previousRun.result !== 'failed') throw new Error('only_failed_capture_run_can_resume');
  const browser = await launch();
  const contexts: BrowserContext[] = [];
  const pages: Partial<Record<Role, Page>> = {};
  const recordingDir = p('.cache/quarantine/recordings', runId);
  await mkdir(recordingDir, {recursive: true});
  const flowHash = await hashFile(p('automation/playwright/flows/table-service.ts'));
  const priorCaptures = await json<Capture[]>(p('.cache/captures.json'), []);
  const shots: string[] = resumeRunId ? priorCaptures.filter(c => c.runId === runId).map(c => c.id) : [];
  if (resumeRunId && !shots.includes('customer-cart')) throw new Error('recorded_customer_submission_required_for_resume');
  const snap = async (role: Role, id: string, state: string) => {
    await capture(pages[role]!, {id, role, flow: 'table-service', runId, flowHash, state}); shots.push(id);
    log('flow_capture_recorded', {role, id, state});
  };
  let orderId = '';
  let cashShiftOpened = false;
  let orderSubmissionAttempted = Boolean(resumeRunId);
  try {
    const admin = await authenticated(browser, 'admin'); contexts.push(admin);
    const tables = z.object({items: z.array(z.object({id: z.string(), name: z.string(), qrToken: z.string(), qrEnabled: z.boolean(), active: z.boolean(), serviceType: z.string()}))}).parse(await read(admin, `/api/admin/tables?q=${encodeURIComponent(tableName)}&page=1&pageSize=100`));
    const table = tables.items.find(t => t.name === tableName && t.active && t.qrEnabled && t.serviceType === 'table');
    if (!table) throw new Error('dedicated_demo_table_missing');
    const qr = new URL(env('FUDIA_DEMO_TABLE_QR_URL'));
    if (qr.origin !== config.baseURL || !qr.pathname.split('/').includes(table.qrToken)) throw new Error('qr_does_not_belong_to_demo_table');
    const floor = z.object({items: z.array(z.object({id: z.string(), order: z.unknown().nullable()}))}).parse(await read(admin, '/api/admin/orders/floor'));
    const floorTable = floor.items.find(t => t.id === table.id);
    if (!floorTable || (!resumeRunId && floorTable.order) || (resumeRunId && !floorTable.order)) throw new Error('demo_table_state_mismatch_no_automatic_delete');
    const expectedTotal = env('FUDIA_DEMO_EXPECTED_TOTAL') ? Number(env('FUDIA_DEMO_EXPECTED_TOTAL')) : undefined;
    if (expectedTotal !== undefined && (!Number.isFinite(expectedTotal) || expectedTotal <= 0)) throw new Error('demo_expected_total_invalid');
    const products = z.object({items: z.array(z.object({name: z.string(), active: z.boolean(), price: z.string(), serviceDestination: z.string()}))}).parse(await read(admin, '/api/admin/products?page=1&pageSize=100'));
    const selectedProduct = products.items.find(product => product.name === env('FUDIA_DEMO_PRODUCT_NAME'));
    if (!selectedProduct?.active || selectedProduct.serviceDestination !== 'kitchen' || (expectedTotal !== undefined && Number(selectedProduct.price) !== expectedTotal)) throw new Error('authorized_demo_product_or_price_mismatch');
    for (const role of ['waiter', 'kitchen', 'cashier'] as const) {
      const context = await authenticated(browser, role, role === 'waiter', recordingDir);
      contexts.push(context); pages[role] = await context.newPage();
    }
    cashShiftOpened = await ensureDemoCashShift(pages.cashier!);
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
    const state = z.object({active: z.boolean(), context: z.object({organizationName: z.string(), locationName: z.string(), name: z.string()}), cart: z.object({items: z.array(z.unknown())})}).parse(await chatState(client, table.qrToken));
    if (!state.active || state.context.organizationName !== config.organizationName || state.context.locationName !== config.locationName || state.context.name !== tableName || state.cart.items.length) throw new Error('customer_scope_or_cart_mismatch');
    const product = env('FUDIA_DEMO_PRODUCT_NAME');
    if (!resumeRunId) {
    const chatLog = client.getByRole('log');
    const before = await chatLog.getByRole('article', {name: 'Mensaje del restaurante'}).count();
    await client.getByLabel('Escribe un mensaje', {exact: true}).fill('¿Qué platos tienen disponibles en la carta?');
    await client.getByRole('button', {name: 'Enviar mensaje', exact: true}).click();
    await expect.poll(() => chatLog.getByRole('article', {name: 'Mensaje del restaurante'}).count(), {timeout: 60000}).toBeGreaterThan(before);
    await expect(client.getByText('El restaurante está respondiendo', {exact: true})).toHaveCount(0);
    await snap('customer', 'customer-assistant', 'real_assistant_response');
    await client.getByRole('button', {name: 'Carta', exact: true}).click();
    await expect(client.getByRole('region', {name: 'Carta del restaurante'})).toBeVisible();
    await expect(client.getByRole('button', {name: `Agregar ${product}`, exact: true})).toBeEnabled();
    await snap('customer', 'customer-menu', 'live_menu_loaded');
    await client.getByRole('button', {name: `Agregar ${product}`, exact: true}).click();
    await client.getByRole('button', {name: /^Mi pedido/}).click();
    await expect(client.getByRole('button', {name: 'Confirmar pedido', exact: true})).toBeEnabled({timeout: 45000});
    if (expectedTotal !== undefined) {
      const cartState = z.object({cart: z.object({total: z.string(), items: z.array(z.unknown())})}).parse(await chatState(client, table.qrToken));
      if (Number(cartState.cart.total) !== expectedTotal || cartState.cart.items.length !== 1) throw new Error('demo_cart_exceeds_authorized_order');
    }
    await snap('customer', 'customer-cart', 'server_confirmation_ready');
    const beforeOrders = z.object({items: z.array(orderSchema)}).parse(await read(admin, '/api/admin/orders?page=1&pageSize=100'));
    const previousIds = new Set(beforeOrders.items.map(o => o.id));
    orderSubmissionAttempted = true;
    await client.getByRole('button', {name: 'Confirmar pedido', exact: true}).click();
    let created: Order | undefined;
    await expect.poll(async () => {
      const list = z.object({items: z.array(orderSchema)}).parse(await read(admin, '/api/admin/orders?page=1&pageSize=100'));
      created = list.items.find(o => o.tableId === table.id && !previousIds.has(o.id));
      return Boolean(created);
    }, {timeout: 60000}).toBe(true);
    orderId = created!.id;
    log('demonstration_order_registered', {runId});
    } else {
      const existing = z.object({id: z.string()}).parse(floorTable.order);
      if (previousRun?.orderId && previousRun.orderId !== existing.id) throw new Error('resumed_order_mismatch');
      orderId = existing.id;
      log('continuing_existing_demonstration_order', {runId, newOrders: 0});
    }
    const original = await orderState(admin, orderId, o => Number(o.total) > 0);
    if (original.tableId !== table.id || original.items?.length !== 1 || original.items[0]?.name !== product || Number(original.items[0].qty) !== 1 || Math.abs(Number(original.total) - Number(original.items[0].unitPrice)) > .001 || (expectedTotal !== undefined && Number(original.total) !== expectedTotal)) throw new Error('order_amount_or_product_mismatch');
    if (!shots.includes('customer-confirmed')) {
      const recorded = p('.cache/quarantine/failures', runId, 'customer.png');
      if (resumeRunId && await exists(recorded)) {
        // Preserve the real confirmation filmed before the read timeout.
        // The image still requires visual and functional review of its hash.
        const reference = priorCaptures.find(c => c.id === 'customer-cart' && c.runId === runId)!;
        const file = `screenshots/customer-confirmed-${runId}.png`;
        await copyFile(recorded, p('.cache/quarantine', file));
        const record: Capture = {...reference, id: 'customer-confirmed', scene: 'customer-confirmed', state: 'order_persisted', file, capturedAt: (await stat(recorded)).mtime.toISOString(), sha256: await hashFile(recorded), verified: false};
        await save(p('.cache/captures.json'), [...priorCaptures.filter(c => c.id !== record.id), record]);
        shots.push(record.id);
      } else await snap('customer', 'customer-confirmed', 'order_persisted');
    }
    const waiter = pages.waiter!;
    await detail(waiter, tableName);
    await expect(waiter.getByRole('dialog')).toContainText(product);
    if (!shots.includes('waiter-received')) await snap('waiter', 'waiter-received', 'same_order_received');
    if (!shots.includes('waiter-sent')) {
      await waiter.getByRole('dialog').getByRole('button', {name: 'Enviar comanda', exact: true}).click();
      await orderState(admin, orderId, o => o.status === 'confirmado');
      await detail(waiter, tableName);
      await snap('waiter', 'waiter-sent', 'order_sent_to_kitchen');
    }
    if (!shots.includes('kitchen-ready')) {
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
    }
    if (original.channel !== 'salon') {
      if (original.channel !== 'whatsapp' || !['payment-before-delivery', 'digital-auto-close'].includes(env('MEDIA_SERVICE_FLOW_MODE'))) throw new Error('deployed_flow_profile_requires_review');
      const paid = await collectDemoPayment(pages.cashier!, admin, original, snap, false);
      if (paid.completedAt) {
        await pages.cashier!.goto('/sales');
        await pages.cashier!.getByRole('button', {name: `Ver detalle de la venta ${original.code}`, exact: true}).click();
        await expect(pages.cashier!.getByRole('dialog')).toContainText(product);
        await snap('cashier', 'order-completed', 'single_payment_zero_balance_delivered_and_completed');
      } else {
        await detail(waiter, tableName);
        await waiter.getByRole('dialog').getByRole('button', {name: 'Entregar', exact: true}).click();
        await orderState(admin, orderId, o => o.status === 'entregado' && Number(o.remainingAmount) === 0);
        await detail(waiter, tableName);
        await snap('waiter', 'waiter-delivered', 'paid_order_delivered');
      }
      const final = await orderState(admin, orderId, o => o.status === 'entregado' && Number(o.remainingAmount) === 0);
      const finalFloor = z.object({items: z.array(z.object({id: z.string(), order: z.unknown().nullable()}))}).parse(await read(admin, '/api/admin/orders/floor'));
      const tableFreed = finalFloor.items.find(t => t.id === table.id)?.order === null;
      const flowMode = paid.completedAt ? 'digital-auto-close' : 'payment-before-delivery';
      await save(p('.cache/runs', `${runId}.json`), {runId, result: 'passed', shots, orderId, total: final.total, tableId: table.id, cashShiftOpened, stateContinuity: true, amountContinuity: final.total === original.total, tableFreed, flowMode, omittedFeatures: ['salon_bill_request', 'salon_bill_close', ...(paid.completedAt ? ['manual_delivery_confirmation'] : [])], recordingDir});
      log('table_service_passed', {runId, captures: shots.length, flowMode, tableFreed});
      return;
    }
    if (!shots.includes('waiter-delivered')) {
      await detail(waiter, tableName);
      const latest = orderSchema.parse(await read(admin, `/api/admin/orders/${encodeURIComponent(orderId)}`));
      if (latest.status !== 'entregado') await waiter.getByRole('dialog').getByRole('button', {name: 'Confirmar entrega', exact: true}).click();
      await orderState(admin, orderId, o => o.status === 'entregado');
      await detail(waiter, tableName);
      await snap('waiter', 'waiter-delivered', 'delivery_confirmed');
    }
    if (!shots.includes('customer-bill')) {
    const incoming = client.getByRole('log').getByRole('article', {name: 'Mensaje del restaurante'});
    const beforeBill = await incoming.count();
    await expect(client.getByRole('button', {name: 'Pedir cuenta', exact: true})).toBeVisible({timeout: 45000});
    await client.getByRole('button', {name: 'Pedir cuenta', exact: true}).click();
    await expect.poll(() => incoming.count(), {timeout: 60000}).toBeGreaterThan(beforeBill);
    await expect(client.getByText('El restaurante está respondiendo', {exact: true})).toHaveCount(0, {timeout: 60000});
    await expect(client.getByRole('log')).toContainText(/cuenta/i, {timeout: 45000});
    await snap('customer', 'customer-bill', 'bill_requested');
    }
    if (!shots.includes('waiter-bill-closed')) {
    await detail(waiter, tableName);
    await waiter.getByRole('dialog').getByRole('button', {name: 'Cerrar cuenta', exact: true}).click();
    await orderState(admin, orderId, o => Boolean(o.billClosedAt));
    await snap('waiter', 'waiter-bill-closed', 'bill_closed');
    }
    const cashier = pages.cashier!;
    await cashier.context().route('**/api/admin/payments', async route => {
      const data = route.request().postDataJSON() as {orderId?: string; amount?: number; fiscal?: unknown};
      if (data.orderId !== orderId || data.fiscal || Number(data.amount) !== Number(original.total)) return route.abort('blockedbyclient');
      await route.fallback();
    });
    await cashier.goto(`/pos?orderId=${encodeURIComponent(orderId)}`);
    const checkout = cashier.getByRole('dialog');
    await expect(checkout).toBeVisible();
    const shiftPicker = checkout.getByRole('combobox', {name: /^Caja para este cobro/});
    if (await shiftPicker.count()) {
      const ownShift = z.object({shift: z.object({id: z.string(), cashRegisterName: z.string()})}).parse(await read(cashier.context(), '/api/admin/cash-shifts/current'));
      if (ownShift.shift.cashRegisterName !== env('FUDIA_DEMO_CASH_REGISTER_NAME')) throw new Error('checkout_demo_shift_mismatch');
      await shiftPicker.selectOption(ownShift.shift.id);
    }
    await snap('cashier', 'checkout-summary', 'same_order_checkout');
    await checkout.getByRole('radio', {name: 'Efectivo', exact: true}).check();
    await checkout.getByRole('button', {name: 'Exacto', exact: true}).click();
    const noFiscal = checkout.getByRole('tab', {name: 'Sin comprobante', exact: true});
    if (await noFiscal.count()) await noFiscal.click();
    await expect(checkout.getByRole('button', {name: 'Cobrar', exact: true})).toBeEnabled();
    await checkout.getByRole('button', {name: 'Cobrar', exact: true}).click();
    await expect(cashier.getByRole('heading', {name: 'Cobro registrado', exact: true})).toBeVisible();
    const final = await orderState(admin, orderId, o => Number(o.remainingAmount) === 0 && Boolean(o.completedAt));
    if (final.total !== original.total) throw new Error('amount_continuity_mismatch');
    await snap('cashier', 'checkout-confirmed', 'paid_and_completed');
    await save(p('.cache/runs', `${runId}.json`), {runId, result: 'passed', shots, orderId, total: final.total, tableId: table.id, cashShiftOpened, stateContinuity: true, amountContinuity: true, recordingDir});
    log('table_service_passed', {runId, captures: shots.length});
  } catch (error) {
    await save(p('.cache/runs', `${runId}.json`), {runId, result: 'failed', orderId, shots, orderSubmissionAttempted, cashShiftOpened, needsManualReconciliation: orderSubmissionAttempted || cashShiftOpened});
    const failures = p('.cache/quarantine/failures', runId);
    await mkdir(failures, {recursive: true});
    for (const [role, page] of Object.entries(pages)) {
      try {await page.screenshot({path: `${failures}/${role}.png`});} catch { /* Private QA only; never promoted automatically. */ }
    }
    // No retry of the workflow: the order might have been persisted already.
    throw error;
  } finally {
    for (const context of contexts) {try {await checkScope(context, config);} catch {/* Customer and expired contexts have no admin session. */} await context.close();}
    await browser.close();
  }
}
