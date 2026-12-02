import {mkdir} from 'node:fs/promises';
import {selectComposition, renderStill} from '@remotion/renderer';
import {bundleProject, browserExecutable} from '../automation/rendering/render';
import {loadEditorial} from '../automation/editorial';
import {selectVideos} from '../src/config/catalog';
import {timeline} from '../automation/rendering/timeline';
import {p, save, log} from '../automation/lib';

const spec = await loadEditorial(selectVideos('service-flow')[0]!);
const plan = await timeline(spec);
await save(p('manifests/generated/service-flow-timeline.json'), plan);
await mkdir(p('output/qa'), {recursive: true});
const serveUrl = await bundleProject(), browser = browserExecutable();
const composition = await selectComposition({serveUrl, id: spec.composition, inputProps: {plan}, browserExecutable: browser});
for (const scene of plan.scenes) {
  const count = Math.max(1, scene.visuals.length);
  for (let i = 0; i < count; i++) {
    const frame = scene.startFrame + Math.floor(scene.durationInFrames * (i + .5) / count);
    const name = `${scene.id}-${i + 1}.png`;
    await renderStill({serveUrl, composition, inputProps: {plan}, frame, output: p('output/qa', name), browserExecutable: browser, logLevel: 'error'});
    log('review_still_ready', {file: name});
  }
}
log('visual_review_frames_ready', {seconds: plan.durationInFrames / plan.fps});
