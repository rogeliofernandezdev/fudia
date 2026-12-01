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
  await expect(page.getByRole('alert')).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  if (overflow) throw new Error('viewport_horizontal_overflow');
  await page.evaluate(() => document.fonts.ready);
  // Pacing is explicitly separate from business synchronization.
  const hold = Number(env('MEDIA_CAPTURE_HOLD_MS') || 1200);
  if (hold > 0) await page.waitForTimeout(Math.min(hold, 5000));
  const dir = p('.cache/quarantine/screenshots');
  await mkdir(dir, {recursive: true});
  const file = `${input.id}-${input.runId}.png`;
  await page.screenshot({path: p('.cache/quarantine/screenshots', file), fullPage: false, animations: 'disabled'});
  const viewport = page.viewportSize()!;
  const result: Capture = {...input, scene: input.id, file: `screenshots/${file}`, sha256: await hashFile(p('.cache/quarantine/screenshots', file)), capturedAt: new Date().toISOString(), duration: hold / 1000, width: viewport.width, height: viewport.height, scopeHash: scopeHash(demoConfig()), sourceCommit: await commit(), result: 'passed', verified: false};
  const records = await json<Capture[]>(capturesFile, []);
  await save(capturesFile, [...records.filter(r => r.id !== input.id), result]);
  return result;
}
