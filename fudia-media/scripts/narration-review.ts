import {mkdir, writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {p, save, run, log, hashFile} from '../automation/lib';
import {videoConfig} from '../automation/config';
import {selectVideos} from '../src/config/catalog';
import {loadEditorial} from '../automation/editorial';
import {cachedNarration, narrationProvider} from '../automation/narration/provider';
import {srt, vtt} from '../automation/narration/subtitles';
import {sceneFrames} from '../automation/rendering/timeline';
import {ffmpeg, audioDuration} from '../automation/postprocessing/ffmpeg';
import type {Cue} from '../src/config/types';

async function main() {
  const {values} = parseArgs({options: {video: {type: 'string', default: 'service-flow'}}});
  const video = await loadEditorial(selectVideos(values.video)[0]!);
  const {fps} = videoConfig();
  const scenes = [], cues: Cue[] = [];
  let frame = 0;
  for (const scene of video.scenes) {
    const narration = await cachedNarration(scene);
    if (!narration) throw new Error(`narration_pending:${scene.id}`);
    const durationInFrames = sceneFrames(narration.duration, scene.minSeconds, fps);
    const start = frame / fps + .4;
    scenes.push({id: scene.id, narration, start, durationInFrames});
    cues.push(...narration.cues.map(cue => ({...cue, start: cue.start + start, end: cue.end + start})));
    frame += durationInFrames;
  }
  const seconds = frame / fps, provider = narrationProvider();
  const stem = `${video.id}-${provider}-narration`;
  const output = p('output/previews', `${stem}.mp3`);
  await mkdir(p('output/previews'), {recursive: true});
  const inputs = scenes.flatMap(scene => ['-i', p('assets', scene.narration.file)]);
  const delays = scenes.map((scene, i) => `[${i}:a]adelay=${Math.round(scene.start * 1000)}:all=1[a${i}]`).join(';');
  const sources = scenes.map((_, i) => `[a${i}]`).join('');
  const filter = `${delays};${sources}amix=inputs=${scenes.length}:normalize=0:dropout_transition=0,apad=whole_dur=${seconds},atrim=duration=${seconds},loudnorm=I=-16:TP=-1.5:LRA=11[out]`;
  await run(ffmpeg(), ['-y', '-hide_banner', ...inputs, '-filter_complex', filter, '-map', '[out]', '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '192k', output]);
  await run(ffmpeg(), ['-v', 'error', '-xerror', '-i', output, '-f', 'null', '-']);
  if (Math.abs(await audioDuration(output) - seconds) > .1) throw new Error('narration_review_duration_mismatch');
  await writeFile(p('output/previews', `${stem}.srt`), srt(cues));
  await writeFile(p('output/previews', `${stem}.vtt`), vtt(cues));
  await save(p('manifests/generated', `${stem}.json`), {mode: 'narration_review_only', video: video.id, provider, seconds, fps, scenes, sha256: await hashFile(output), applicationCapture: 'pending'});
  log('narration_review_ready', {file: `output/previews/${stem}.mp3`, seconds});
}
main().catch(error => {log('narration_review_failed', {code: error instanceof Error ? error.message : 'unknown'}); process.exitCode = 1;});
