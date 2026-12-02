import {renderMedia, selectComposition} from '@remotion/renderer';
import {bundleProject, browserExecutable} from '../automation/rendering/render';
import {loadEditorial} from '../automation/editorial';
import {selectVideos} from '../src/config/catalog';
import {timeline} from '../automation/rendering/timeline';
import {p, save, log} from '../automation/lib';
import type {Timeline} from '../src/config/types';

const video = await loadEditorial(selectVideos('service-flow')[0]!);
const plan = await timeline(video);
const scene = plan.scenes.find(s => s.id === 'flow-06-kitchen')!;
const localPlan: Timeline = {...plan, music: undefined, scenes: [{...scene, startFrame: 0}], durationInFrames: scene.durationInFrames};
const serveUrl = await bundleProject(), browser = browserExecutable();
const composition = await selectComposition({serveUrl, id: video.composition, inputProps: {plan: localPlan}, browserExecutable: browser});
const resolved = composition.props as {plan: Timeline};
if (resolved.plan.scenes.length !== 1 || resolved.plan.scenes[0]?.id !== scene.id) throw new Error('resolved_scene_does_not_match_requested_scene');
await save(p('manifests/generated/local-scene-render-proof.json'), {requested: scene.id, resolved: resolved.plan.scenes[0].id, startFrame: resolved.plan.scenes[0].startFrame});
await renderMedia({serveUrl, composition, inputProps: {plan: localPlan}, codec: 'h264', audioCodec: 'aac', pixelFormat: 'yuv420p', outputLocation: p('output/qa/fixed-kitchen-pilot.mp4'), frameRange: [0, 179], scale: .5, concurrency: 4, browserExecutable: browser, enforceAudioTrack: true, logLevel: 'error'});
log('local_scene_pilot_rendered', {scene: scene.id});
