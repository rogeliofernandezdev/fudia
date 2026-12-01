import {expect} from '@playwright/test';
import {overviewFlows} from './catalog';
import {launch, authenticated, checkScope} from '../helpers/session';
import {capture, capturesFile} from '../helpers/capture';
import {commit, env, hash, hashFile, json, localAsset, exists, log} from '../../lib';
import {demoConfig, scopeHash} from '../../config';
import type {Capture} from '../../../src/config/types';

export async function captureOverviews(selected?: string, force = false) {
  const config = demoConfig();
  const browser = await launch();
  const runId = String(Date.now());
  try {
    const flows = selected ? overviewFlows.filter(flow => flow.id === selected) : overviewFlows;
    if (!flows.length) throw new Error('flow_not_found');
    for (const flow of flows) {
      const revision = env('MEDIA_CAPTURE_REVISION');
      const flowHash = hash(JSON.stringify({flow, revision}));
      const previous = (await json<Capture[]>(capturesFile, [])).find(c => c.id === flow.id);
      if (!force && revision && previous?.verified && previous.sourceCommit === await commit() && previous.scopeHash === scopeHash(config) && previous.flowHash === flowHash && await exists(localAsset(previous.file)) && await hashFile(localAsset(previous.file)) === previous.sha256) {log('capture_cache_hit', {id: flow.id}); continue;}
      const context = await authenticated(browser, flow.role === 'customer' ? 'admin' : flow.role, flow.role === 'waiter');
      try {
        const page = await context.newPage();
        const loaded = page.waitForResponse(r => r.url().includes(flow.response) && r.request().method() === 'GET' && r.ok());
        await page.goto(flow.route, {waitUntil: 'domcontentloaded'});
        await loaded;
        await expect(page.getByRole('heading', {name: env(`MEDIA_HEADING_${flow.id.replaceAll('-', '_').toUpperCase()}`) || flow.heading, exact: true})).toBeVisible();
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        await checkScope(context, config);
        await capture(page, {id: flow.id, flow: 'overviews', role: flow.role, state: 'loaded', runId, flowHash});
        log('capture_quarantined', {id: flow.id});
      } finally {await context.close();}
    }
  } finally {await browser.close();}
}
