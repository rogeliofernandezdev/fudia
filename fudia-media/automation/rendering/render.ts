import {bundle} from '@remotion/bundler';
import {renderMedia, selectComposition, renderStill} from '@remotion/renderer';
import {chromium} from '@playwright/test';
import {mkdir, rename, writeFile} from 'node:fs/promises';
import {p, hash, hashFile, save, json, exists, env, run, log} from '../lib';
import {timeline, timelineCues} from './timeline';
import {srt, vtt} from '../narration/subtitles';
import {ffmpeg} from '../postprocessing/ffmpeg';
import type {Timeline, TimelineScene, VideoSpec} from '../../src/config/types';

export const browserExecutable = () => env('MEDIA_BROWSER_EXECUTABLE') || chromium.executablePath();
export async function bundleProject() {
  log('bundle_started');
  const url = await bundle({entryPoint: p('src/index.tsx'), publicDir: p('assets'), outDir: p('dist')});
  log('bundle_completed');
  return url;
}
export type RenderRecord = {id: string; scene?: string; file: string; finalFile?: string; sha256: string; plan: Timeline; preview: boolean; subtitles: boolean};
export function sceneCacheKey(scene: TimelineScene, plan: Timeline, sourceHash: string, assetHashes: string[]) {
  // Chunks always render at local frame zero. Moving an earlier scene must not
  // invalidate an unchanged later chunk or a shared tutorial outro.
  return hash(JSON.stringify({scene: {...scene, startFrame: 0}, width: plan.width, height: plan.height, fps: plan.fps, subtitles: plan.subtitles, music: plan.music, reducedMotion: plan.reducedMotion, sourceHash, assetHashes, preview: plan.preview}));
}
export async function render(spec: VideoSpec, options: {scene?: string; preview?: boolean; subtitles?: boolean; force?: boolean}) {
  const plan = await timeline(spec, options);
  const browser = browserExecutable();
  const serveUrl = await bundleProject();
  const composition = await selectComposition({serveUrl, id: spec.composition, inputProps: {plan}, browserExecutable: browser});
  const sourceHash = await hashFile(p('dist/bundle.js'));
  const fps = plan.fps;
  const concurrency = Number(env('MEDIA_RENDER_CONCURRENCY') || 4);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) throw new Error('invalid_render_concurrency');
  const folder = options.preview ? 'previews' : spec.group;
  const stem = `${spec.id}${options.scene ? `-${options.scene}` : ''}-${options.subtitles === false ? 'clean' : 'subtitled'}`;
  const output = p('output', folder, `${stem}.mp4`);
  await mkdir(p('output', folder), {recursive: true});
  // Scene cache includes all props, assets, narration and bundled source.
  const chunks: string[] = [];
  for (const scene of plan.scenes) {
    const assetHashes = scene.narration ? [await hashFile(p('assets', scene.narration.file))] : [];
    const key = sceneCacheKey(scene, plan, sourceHash, assetHashes);
    const chunk = p('.cache/renders', `${key}.mp4`);
    await mkdir(p('.cache/renders'), {recursive: true});
    if (options.force || !await exists(chunk)) {
      // Music is mixed once after assembly to preserve continuity between cached scenes.
      const localPlan: Timeline = {...plan, music: undefined, scenes: [{...scene, startFrame: 0}], durationInFrames: scene.durationInFrames};
      const pendingChunk = chunk.replace(/\.mp4$/, `-${process.pid}.partial.mp4`);
      await renderMedia({serveUrl, composition: {...composition, durationInFrames: scene.durationInFrames}, codec: 'h264', audioCodec: 'aac', pixelFormat: 'yuv420p', outputLocation: pendingChunk, inputProps: {plan: localPlan}, browserExecutable: browser, concurrency, ...(options.preview ? {scale: .5, crf: 26} : {crf: 18}), enforceAudioTrack: true, logLevel: 'error'});
      await rename(pendingChunk, chunk);
      log('scene_rendered', {video: spec.id, scene: scene.id});
    } else log('scene_render_cache_hit', {video: spec.id, scene: scene.id});
    chunks.push(chunk);
  }
  // Paths are local and generated internally. FFmpeg concat demuxer receives escaped paths, never a shell.
  const list = p('.cache/renders', `${stem}.txt`);
  await writeFile(list, chunks.map(file => `file '${file.replaceAll('\\', '/').replaceAll("'", "'\\''")}'`).join('\n'));
  await run(ffmpeg(), ['-y', '-hide_banner', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', output]);
  await mkdir(p('assets/subtitles'), {recursive: true});
  const cues = timelineCues(plan);
  await writeFile(p('assets/subtitles', `${stem}.srt`), srt(cues));
  await writeFile(p('assets/subtitles', `${stem}.vtt`), vtt(cues));
  await mkdir(p('output/thumbnails'), {recursive: true});
  await renderStill({serveUrl, composition, inputProps: {plan}, frame: Math.min(Math.round(fps * 2), plan.durationInFrames - 1), output: p('output/thumbnails', `${stem}.png`), browserExecutable: browser, logLevel: 'error'});
  const record: RenderRecord = {id: spec.id, scene: options.scene, file: output, sha256: await hashFile(output), plan: options.preview ? {...plan, width: Math.round(plan.width / 2), height: Math.round(plan.height / 2)} : plan, preview: Boolean(options.preview), subtitles: options.subtitles !== false};
  const records = await json<RenderRecord[]>(p('.cache/rendered.json'), []);
  await save(p('.cache/rendered.json'), [...records.filter(r => r.file !== output), record]);
  // Public render manifest excludes tenant identifiers, credentials, URLs and source scopes.
  await save(p('manifests/generated', `${stem}.json`), {...record.plan, scenes: record.plan.scenes.map(s => ({id: s.id, title: s.title, startFrame: s.startFrame, durationInFrames: s.durationInFrames, transitionFrames: s.transitionFrames, narration: s.narration, visualAssets: s.visuals.map(c => ({id: c.id, file: c.file, sha256: c.sha256})), subtitles: s.narration?.cues, soundEffects: []})), outputSha256: record.sha256});
  return record;
}
