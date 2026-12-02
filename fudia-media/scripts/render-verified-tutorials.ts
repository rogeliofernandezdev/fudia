import {selectVideos} from '../src/config/catalog';
import {loadEditorial} from '../automation/editorial';
import {cachedNarration} from '../automation/narration/provider';
import {render, type RenderRecord} from '../automation/rendering/render';
import {mixMusic, normalize, verifyVideo} from '../automation/postprocessing/ffmpeg';
import {json, p, save, localAsset, log, hashFile, redact} from '../automation/lib';

async function main() {
  const ids = ['tutorial-assistant', 'tutorial-mobile-order', 'tutorial-waiter', 'tutorial-kitchen'];
  const requested = process.argv[2];
  if (requested && !ids.includes(requested)) throw new Error('tutorial_has_no_verified_production_flow');
  const videos = await Promise.all(ids.filter(id => !requested || id === requested).map(async id => loadEditorial(selectVideos(id)[0]!)));
  // Check the whole selection before starting expensive renders. Voice generation
  // is explicit and runs separately to avoid competing with Chromium for RAM.
  for (const video of videos) for (const scene of video.scenes) if (!await cachedNarration(scene)) throw new Error(`tutorial_narration_pending:${video.id}/${scene.id}`);
  for (const video of videos) {
    const record = await render(video, {subtitles: true});
    const mixed = record.file.replace(/\.mp4$/, '-mixed.mp4');
    const final = record.file.replace(/\.mp4$/, '-final.mp4');
    const input = record.plan.music ? mixed : record.file;
    if (record.plan.music) await mixMusic(record.file, localAsset(record.plan.music), mixed);
    await normalize(input, final, record.plan.fps);
    await verifyVideo(final, {...record.plan, duration: record.plan.durationInFrames / record.plan.fps, audio: true});
    const records = await json<RenderRecord[]>(p('.cache/rendered.json'));
    const stored = records.find(r => r.file === record.file)!;
    stored.finalFile = final;
    await save(p('.cache/rendered.json'), records);
    await save(p('manifests/generated', `${video.id}-delivery.json`), {video: video.id, seconds: record.plan.durationInFrames / record.plan.fps, sha256: await hashFile(final), technicalVerification: 'passed', captures: record.plan.scenes.flatMap(s => s.visuals.map(v => v.id))});
    log('verified_tutorial_delivered', {video: video.id, seconds: record.plan.durationInFrames / record.plan.fps});
  }
}
main().catch(error => {log('verified_tutorial_render_failed', {code: redact(error instanceof Error ? error.message : 'unknown')}); process.exitCode = 1;});
