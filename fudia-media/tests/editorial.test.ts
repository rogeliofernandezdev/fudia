import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadEditorial} from '../automation/editorial';
import {selectVideos} from '../src/config/catalog';
import {validateFocus} from '../automation/rendering/timeline';
import {sceneCacheKey} from '../automation/rendering/render';
import type {Timeline, TimelineScene} from '../src/config/types';

test('verified digital flow avoids claiming unsupported table billing or manual delivery', async () => {
  const original = process.env.MEDIA_SERVICE_FLOW_MODE;
  try {
    process.env.MEDIA_SERVICE_FLOW_MODE = 'digital-auto-close';
    const video = await loadEditorial(selectVideos('service-flow')[0]!);
    const ids = video.scenes.map(s => s.id);
    assert.ok(ids.indexOf('flow-09-checkout') < ids.indexOf('flow-07-delivery'));
    const captures = video.scenes.flatMap(s => s.captures);
    assert.ok(captures.includes('order-completed'));
    for (const unsupported of ['customer-bill', 'waiter-bill-closed', 'waiter-delivered']) assert.ok(!captures.includes(unsupported));
    process.env.MEDIA_SERVICE_FLOW_MODE = 'unknown';
    await assert.rejects(loadEditorial(selectVideos('service-flow')[0]!));
  } finally {if (original === undefined) delete process.env.MEDIA_SERVICE_FLOW_MODE; else process.env.MEDIA_SERVICE_FLOW_MODE = original;}
});

test('camera framing stays inside the verified screenshot', () => {
  validateFocus({x: 20, y: 30, width: 500, height: 300}, 1920, 1080);
  assert.throws(() => validateFocus({x: -1, y: 0, width: 500, height: 300}, 1920, 1080));
  assert.throws(() => validateFocus({x: 1500, y: 0, width: 500, height: 300}, 1920, 1080));
});

test('moving an unchanged scene preserves its render cache', () => {
  const scene: TimelineScene = {id: 'scene', title: 'Fudia', text: '', minSeconds: 1, captures: [], visuals: [], startFrame: 0, durationInFrames: 60, transitionFrames: 18};
  const plan: Timeline = {id: 'test', name: 'test', composition: 'test', width: 1920, height: 1080, fps: 60, durationInFrames: 60, scenes: [scene], subtitles: true, preview: false, reducedMotion: false};
  assert.equal(sceneCacheKey(scene, plan, 'source', []), sceneCacheKey({...scene, startFrame: 600}, plan, 'source', []));
  assert.notEqual(sceneCacheKey(scene, plan, 'source', []), sceneCacheKey({...scene, durationInFrames: 120}, plan, 'source', []));
});
