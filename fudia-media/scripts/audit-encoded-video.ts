import path from 'node:path';
import {mkdir, readFile} from 'node:fs/promises';
import {selectVideos} from '../src/config/catalog';
import {loadEditorial} from '../automation/editorial';
import {timeline} from '../automation/rendering/timeline';
import {ffmpeg, probe} from '../automation/postprocessing/ffmpeg';
import {p, run, save, hashFile, exists, log} from '../automation/lib';

async function main() {
  const file = path.resolve(process.argv[2] || p('output/commercial/service-flow-subtitled-final.mp4'));
  if (!file.startsWith(p('output') + path.sep)) throw new Error('video_audit_outside_output');
  const plan = await timeline(await loadEditorial(selectVideos('service-flow')[0]!));
  const sha256 = await hashFile(file);
  const folder = p('output/qa', `encoded-${sha256.slice(0, 12)}`);
  await mkdir(folder, {recursive: true});
  const fingerprints: {scene: string; kind?: string; bits: bigint}[] = [];
  const frames = [];
  for (const scene of plan.scenes) {
    const seconds = scene.startFrame / plan.fps + Math.min(2, scene.durationInFrames / plan.fps / 2);
    const gray = path.join(folder, `${scene.id}.gray`);
    await run(ffmpeg(), ['-y', '-v', 'error', '-ss', String(seconds), '-i', file, '-frames:v', '1', '-vf', 'scale=9:8,format=gray', '-f', 'rawvideo', gray]);
    const pixels = await readFile(gray);
    let bits = 0n;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits = (bits << 1n) | BigInt(pixels[y * 9 + x]! > pixels[y * 9 + x + 1]! ? 1 : 0);
    fingerprints.push({scene: scene.id, kind: scene.kind, bits});
    const count = Math.max(1, scene.visuals.length);
    for (let i = 0; i < count; i++) {
      const at = (scene.startFrame + Math.floor(scene.durationInFrames * (i + .5) / count)) / plan.fps;
      const output = path.join(folder, `${scene.id}-${i + 1}.png`);
      await run(ffmpeg(), ['-y', '-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', output]);
      frames.push({scene: scene.id, visual: scene.visuals[i]?.id, seconds: at, file: output});
    }
  }
  const intro = fingerprints.find(f => f.kind === 'intro')!;
  const distances = fingerprints.filter(f => f.kind !== 'intro' && f.kind !== 'outro').map(f => ({scene: f.scene, distanceFromIntro: (f.bits ^ intro.bits).toString(2).replaceAll('0', '').length}));
  const repeatedIntro = distances.filter(d => d.distanceFromIntro <= 3);
  // This checks decoded media, independently of the requested React props.
  await save(path.join(folder, 'visual-audit.json'), {file, sha256, frames, distances, repeatedIntro, visualComparison: 'inspect_extracted_encoded_frames'});
  if (repeatedIntro.length) throw new Error('encoded_video_repeats_intro');

  const audioFolder = p('.cache/audio-proof');
  await mkdir(audioFolder, {recursive: true});
  const audioFile = path.join(audioFolder, `${sha256}.f32`);
  if (!await exists(audioFile)) await run(ffmpeg(), ['-y', '-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', audioFile]);
  const floats = async (name: string) => {const b = await readFile(name); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));};
  const audio = await floats(audioFile), correlations = [];
  for (const scene of plan.scenes) {
    if (!scene.narration) continue;
    const reference = path.join(audioFolder, `${scene.narration.sha256}.f32`);
    if (!await exists(reference)) await run(ffmpeg(), ['-y', '-v', 'error', '-i', p('assets', scene.narration.file), '-ac', '1', '-ar', '16000', '-f', 'f32le', reference]);
    const expected = await floats(reference);
    const length = Math.min(expected.length, 16000 * 5);
    const start = Math.round((scene.startFrame / plan.fps + .4) * 16000);
    const correlation = (shift: number) => {
      let xy = 0, xx = 0, yy = 0;
      for (let i = 0; i < length; i += 16) {const x = expected[i]!, y = audio[start + shift + i] ?? 0; xy += x * y; xx += x * x; yy += y * y;}
      return xy / Math.sqrt(xx * yy || 1);
    };
    let best = -1, lag = 0;
    for (let offset = -4000; offset <= 4000; offset += 16) {const value = correlation(offset); if (value > best) {best = value; lag = offset;}}
    const coarse = lag;
    for (let offset = coarse - 16; offset <= coarse + 16; offset++) {const value = correlation(offset); if (value > best) {best = value; lag = offset;}}
    correlations.push({scene: scene.id, correlation: best, offsetMs: lag / 16});
  }
  const mismatches = correlations.filter(c => c.correlation < .7);
  await save(path.join(folder, 'audio-audit.json'), {file, sha256, correlations, mismatches, probe: await probe(file)});
  if (mismatches.length) throw new Error('encoded_narration_does_not_match_scene');
  log('encoded_content_verified', {file: path.basename(file), scenes: plan.scenes.length, frames: frames.length, repeatedIntro: 0, matchingNarrations: correlations.length, proof: folder});
}
main().catch(error => {log('encoded_content_audit_failed', {code: error instanceof Error ? error.message : 'unknown'}); process.exitCode = 1;});
