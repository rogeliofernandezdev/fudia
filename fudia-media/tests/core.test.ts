import test from 'node:test';
import assert from 'node:assert/strict';
import {assertScope} from '../automation/config';
import {assertCleanText} from '../automation/privacy';
import {sceneFrames, timeline, timelineCues} from '../automation/rendering/timeline';
import {alignedCues, srt, vtt} from '../automation/narration/subtitles';
import {narrationHash, voiceSettings} from '../automation/narration/elevenlabs';
import {localAsset} from '../automation/lib';
import {videos} from '../src/config/catalog';
import {entrance} from '../src/components/motion';
import type {Timeline} from '../src/config/types';

const config = {baseURL: 'https://demo.example.test', organizationId: 'demo-org', locationId: 'demo-location', organizationName: 'Demo', locationName: 'Principal'};
const context = {user: {platformAdmin: false}, organization: {id: 'demo-org', name: 'Demo'}, location: {id: 'demo-location', name: 'Principal'}};
test('scope requires exact tenant and location, and rejects platform administrators', () => {
  assert.doesNotThrow(() => assertScope(context, config));
  assert.throws(() => assertScope({...context, organization: {...context.organization, id: 'other'}}, config));
  assert.throws(() => assertScope({...context, location: {...context.location, id: 'other'}}, config));
  assert.throws(() => assertScope({...context, user: {platformAdmin: true}}, config));
  assert.throws(() => assertScope({...context, location: {...context.location, name: 'Real business'}}, config));
});
test('privacy rejects internal codes, URLs, email addresses and secrets', () => {
  for (const text of ['CJ-ABC123', 'CAJ-123', 'CLI-123', 'OC-123', 'REC-123', 'https://internal.test', 'person@example.test', 'Bearer secret.token']) assert.throws(() => assertCleanText(text));
  assert.doesNotThrow(() => assertCleanText('Pedido PED-123 · S/ 32.00 · F001-123'));
  assert.throws(() => assertCleanText('contraseña extremadamente privada', ['extremadamente privada']));
});
test('asset paths cannot escape the public asset root', () => {
  assert.throws(() => localAsset('../../.env'));
  assert.throws(() => localAsset('C:\\Windows\\private.txt'));
  assert.ok(localAsset('screenshots/demo.png').endsWith('demo.png'));
});
test('narration hash includes text, voice, model and stable settings', () => {
  const a = narrationHash('Fudia', 'Jamie', 'multilingual');
  assert.equal(a, narrationHash('Fudia', 'Jamie', 'multilingual'));
  assert.notEqual(a, narrationHash('Fudia.', 'Jamie', 'multilingual'));
  assert.notEqual(a, narrationHash('Fudia', 'Other', 'multilingual'));
  assert.notEqual(a, narrationHash('Fudia', 'Jamie', 'flash'));
  const old = voiceSettings.speed;
  voiceSettings.speed = .8;
  assert.notEqual(a, narrationHash('Fudia', 'Jamie', 'multilingual'));
  voiceSettings.speed = old;
});
test('scene length never cuts narration and reserves entrance and exit', () => {
  assert.equal(sceneFrames(12.24, 5, 60), 795);
  assert.equal(sceneFrames(1, 10, 60), 600);
  assert.throws(() => sceneFrames(Number.NaN, 5, 60));
  assert.throws(() => sceneFrames(1, -1, 60));
});
test('alignment produces timestamped captions and rejects corrupt arrays', () => {
  const chars = [...'Fudia. Todo conectado.'];
  const cues = alignedCues({characters: chars, character_start_times_seconds: chars.map((_, i) => i * .1), character_end_times_seconds: chars.map((_, i) => (i + 1) * .1)});
  assert.equal(cues[0]?.text, 'Fudia.');
  assert.equal(cues.at(-1)?.text, 'Todo conectado.');
  assert.match(srt(cues), /00:00:00,000 --> 00:00:00,600/);
  assert.match(vtt(cues), /^WEBVTT\n\n/);
  assert.throws(() => alignedCues({characters: ['a'], character_start_times_seconds: [], character_end_times_seconds: [1]}));
  assert.throws(() => alignedCues({characters: ['a'], character_start_times_seconds: [2], character_end_times_seconds: [1]}));
});
test('final render refuses absent narration instead of substituting silence', async () => {
  const spec = {...videos.find(v => v.id === 'commercial')!, scenes: [{id: 'test', title: 'Test', text: 'Un audio que no fue generado.', captures: [], minSeconds: 5}]};
  await assert.rejects(() => timeline(spec), /narration_pending/);
});
test('preview also refuses fictional or unreviewed app screenshots', async () => {
  const spec = {...videos.find(v => v.id === 'commercial')!, scenes: [{id: 'test', title: 'Test', text: '', captures: ['never-recorded'], minSeconds: 5}]};
  await assert.rejects(() => timeline(spec, {preview: true}), /verified_capture_pending/);
});
test('unfinished tutorial scripts cannot reach final rendering', async () => {
  const spec = videos.find(v => v.id === 'tutorial-products')!;
  assert.ok(spec.pendingReason);
  await assert.rejects(() => timeline(spec), /video_pending/);
});
test('catalog defines 22 tutorials and 9 separately laid-out social compositions', () => {
  assert.equal(videos.filter(v => v.group === 'tutorials').length, 22);
  assert.equal(videos.filter(v => v.group === 'social').length, 9);
  assert.equal(new Set(videos.map(v => v.composition)).size, videos.length);
});
test('brand preview works without credentials and deterministic entrance is stable', async () => {
  const spec = videos.find(v => v.id === 'brand-preview')!;
  const plan = await timeline(spec, {preview: true});
  assert.equal(plan.durationInFrames, 420);
  assert.equal(entrance(0, 60), 0);
  assert.equal(entrance(60, 60), 1);
  assert.equal(entrance(15, 60), entrance(15, 60));
});
test('caption offset follows narration entrance and scene start', () => {
  const plan = {fps: 60, scenes: [{startFrame: 600, narration: {cues: [{text: 'Fudia', start: 1, end: 2}]}}]} as Timeline;
  assert.deepEqual(timelineCues(plan), [{text: 'Fudia', start: 11.4, end: 12.4}]);
});
