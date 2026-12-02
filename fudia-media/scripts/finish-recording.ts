import {expect} from '@playwright/test';
import {launch, authenticated} from '../automation/playwright/helpers/session';
import {capture} from '../automation/playwright/helpers/capture';
import {env, p, json, save, hashFile, log} from '../automation/lib';
import type {Capture} from '../src/config/types';

async function main() {
  const runId = process.argv[2];
  if (!runId || !/^\d{13}$/.test(runId)) throw new Error('capture_run_required');
  const file = p('.cache/runs', `${runId}.json`);
  const run = await json<{orderId: string; shots: string[]; [key: string]: unknown}>(file);
  if (!run.orderId || !run.shots.includes('checkout-confirmed')) throw new Error('recorded_payment_proof_required');
  const browser = await launch();
  const context = await authenticated(browser, 'cashier');
  try {
    const read = async (route: string) => {const response = await context.request.get(route); if (!response.ok()) throw new Error('final_order_audit_failed'); return response.json();};
    const order = await read(`/api/admin/orders/${encodeURIComponent(run.orderId)}`);
    const pos = await read(`/api/admin/pos/orders/${encodeURIComponent(run.orderId)}`);
    const floor = await read('/api/admin/orders/floor');
    if (!order.completedAt || order.status !== 'entregado' || Number(order.remainingAmount) !== 0 || Number(order.total) !== Number(env('FUDIA_DEMO_EXPECTED_TOTAL')) || pos.payments?.length !== 1 || Number(pos.paidAmount) !== Number(order.total) || pos.fiscalDocument) throw new Error('completed_order_or_single_payment_not_verified');
    const tableFreed = floor.items.some((t: {id: string; order: unknown}) => t.id === order.tableId && t.order === null);
    if (!tableFreed) throw new Error('table_not_freed');
    const page = await context.newPage();
    await page.goto('/sales');
    await page.getByRole('button', {name: `Ver detalle de la venta ${order.code}`, exact: true}).click();
    await expect(page.getByRole('dialog')).toContainText(env('FUDIA_DEMO_PRODUCT_NAME'));
    await capture(page, {id: 'order-completed', role: 'cashier', flow: 'table-service', runId, flowHash: await hashFile(p('automation/playwright/flows/table-service.ts')), state: 'single_payment_zero_balance_delivered_and_completed'});
    const records = await json<Capture[]>(p('.cache/captures.json'));
    await save(file, {...run, result: 'passed', shots: records.filter(c => c.runId === runId).map(c => c.id), total: order.total, stateContinuity: true, amountContinuity: true, tableFreed, paymentCount: 1, realFunds: false, fiscalDocument: false, flowMode: 'digital-auto-close', omittedFeatures: ['manual_delivery_confirmation', 'salon_bill_request', 'salon_bill_close'], needsManualReconciliation: false});
    log('complete_demo_flow_verified', {captures: records.filter(c => c.runId === runId).length, total: order.total, paymentCount: 1, tableFreed, completed: true});
  } finally {await context.close(); await browser.close();}
}
main().catch(error => {log('final_recording_audit_failed', {code: error instanceof Error ? error.message : 'unknown'}); process.exitCode = 1;});
