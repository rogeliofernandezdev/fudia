import {mkdir} from 'node:fs/promises';
import type {Page} from '@playwright/test';
import {expect} from '@playwright/test';
import type {Capture, Role} from '../../../src/config/types';
import {p, env, hashFile, json, save, commit} from '../../lib';
import {assertCleanText} from '../../privacy';
import {demoConfig, scopeHash} from '../../config';

export const capturesFile = p('.cache/captures.json');
export async function capture(page: Page, input: {id: string; flow: string; state: string; role: Role; runId: string; flowHash: string}): Promise<Capture> {
  const forbidden = Object.entries(process.env).filter(([key]) => /PASSWORD|API_KEY|_EMAIL|BASE_URL/.test(key)).map(([, value]) => value ?? '').filter(Boolean);
  const text = await page.locator('body').innerText();
  assertCleanText(text, forbidden);
  // The app keeps an empty ARIA live region mounted even when there is no error.
  await expect(page.getByRole('alert').filter({hasText: /\S/})).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  if (overflow) throw new Error('viewport_horizontal_overflow');
  await page.evaluate(() => document.fonts.ready);
  // Pacing is explicitly separate from business synchronization.
  const hold = Number(env('MEDIA_CAPTURE_HOLD_MS') || 1200);
  if (hold > 0) await page.waitForTimeout(Math.min(hold, 5000));
  const dir = p('.cache/quarantine/screenshots');
  await mkdir(dir, {recursive: true});
  const file = `${input.id}-${input.runId}.png`;
  const viewport = page.viewportSize()!;
  let clip = {x: 0, y: 0, ...viewport};
  let privateName = '';
  let privacyRoot = page.getByRole('main');
  if (input.role !== 'customer') {
    const account = await page.context().request.get('/api/admin/context');
    if (!account.ok()) throw new Error('capture_operator_privacy_unavailable');
    const identity = await account.json() as {user: {name: string}};
    privateName = identity.user.name;
    // Frame real application content, excluding the account name in the shell.
    // No DOM changes or replacement interfaces are used for privacy.
    const alert = page.getByRole('alertdialog');
    const dialog = await alert.count() === 1 && await alert.isVisible() ? alert : page.getByRole('dialog');
    let box = await dialog.count() === 1 && await dialog.isVisible() ? await dialog.boundingBox() : null;
    if (box) privacyRoot = dialog;
    if (!box) {
      const main = page.getByRole('main');
      const bounds = await main.boundingBox();
      const header = await main.locator(':scope > header').boundingBox();
      if (!bounds || !header) throw new Error('privacy_content_frame_unavailable');
      box = {x: bounds.x, y: header.y + header.height, width: bounds.width, height: viewport.height - header.y - header.height};
    }
    const x = Math.max(0, Math.ceil(box.x)), y = Math.max(0, Math.ceil(box.y));
    clip = {x, y, width: Math.floor(Math.min(viewport.width - x, box.x + box.width - x)), height: Math.floor(Math.min(viewport.height - y, box.y + box.height - y))};
    if (clip.width < 100 || clip.height < 100) throw new Error('privacy_content_frame_invalid');
  }
  const masks = privateName ? [privacyRoot.getByText(privateName, {exact: false})] : [];
  const shiftPicker = page.getByRole('combobox', {name: /^Caja para este cobro/});
  if (await shiftPicker.count()) masks.push(shiftPicker);
  await page.screenshot({path: p('.cache/quarantine/screenshots', file), clip, fullPage: false, animations: 'disabled', mask: masks, maskColor: '#f4f7ff'});
  const result: Capture = {...input, scene: input.id, file: `screenshots/${file}`, sha256: await hashFile(p('.cache/quarantine/screenshots', file)), capturedAt: new Date().toISOString(), duration: hold / 1000, width: clip.width, height: clip.height, scopeHash: scopeHash(demoConfig()), sourceCommit: await commit(), result: 'passed', verified: false};
  const records = await json<Capture[]>(capturesFile, []);
  await save(capturesFile, [...records.filter(r => r.id !== input.id), result]);
  return result;
}
