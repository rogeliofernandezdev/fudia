import {mkdir} from 'node:fs/promises';
import {z} from 'zod';
import {env, p, json, save, hash, hashFile, exists, localAsset, run, log} from '../lib';
import {audioDuration} from '../postprocessing/ffmpeg';
import type {Narration, SceneSpec, VideoSpec, Cue} from '../../src/config/types';

export function kokoroConfig() {
  return {voiceId: z.enum(['ef_dora', 'em_alex', 'em_santa']).parse(env('KOKORO_VOICE') || 'em_alex'), speed: z.coerce.number().min(.7).max(1.3).parse(env('KOKORO_SPEED') || .96), modelId: 'kokoro-82m-v1.0-onnx-fp32', engine: 'kokoro-onnx@0.6.1'};
}
export const kokoroHash = (text: string) => hash(JSON.stringify({provider: 'kokoro', text, ...kokoroConfig(), language: 'es', captions: 'phoneme-or-measured-phrase-v1'}));
export const kokoroPython = () => env('KOKORO_PYTHON') || p('.cache/kokoro-python/Scripts/python.exe');
export async function checkKokoro() {
  kokoroConfig();
  for (const file of [kokoroPython(), p('.cache/kokoro/kokoro-v1.0.onnx'), p('.cache/kokoro/voices-v1.0.bin')]) if (!await exists(file)) throw new Error('kokoro_setup_required');
  return {available: true, ...kokoroConfig()};
}
export async function cachedKokoro(scene: SceneSpec): Promise<Narration | undefined> {
  if (!scene.text) return undefined;
  const key = kokoroHash(scene.text);
  const data = await json<Narration | null>(p('.cache/narration', `${key}.json`), null);
  const config = kokoroConfig();
  return data && data.hash === key && data.text === scene.text && data.voiceId === config.voiceId && data.modelId === config.modelId && await exists(localAsset(data.file)) && data.sha256 === await hashFile(localAsset(data.file)) ? data : undefined;
}
export async function narrateKokoro(videos: VideoSpec[], sceneId?: string, generate = false) {
  const unique = new Map<string, SceneSpec>();
  for (const video of videos) {
    if (video.pendingReason) throw new Error(`script_not_verified:${video.id}`);
    for (const scene of video.scenes.filter(s => !sceneId || s.id === sceneId)) if (scene.text) unique.set(kokoroHash(scene.text), scene);
  }
  if (!unique.size) throw new Error('narration_selection_empty');
  const pending: [string, SceneSpec][] = [];
  for (const entry of unique) if (!await cachedKokoro(entry[1])) pending.push(entry);
  const estimate = {provider: 'kokoro', scenes: unique.size, pending: pending.length, characters: pending.reduce((sum, [, s]) => sum + s.text.length, 0), cached: unique.size - pending.length, apiCalls: 0, generated: false};
  log('local_narration_plan', estimate);
  if (!generate || !pending.length) return estimate;
  const config = await checkKokoro();
  await mkdir(p('assets/narration'), {recursive: true});
  await mkdir(p('.cache/narration'), {recursive: true});
  const jobs = pending.map(([key, scene]) => ({id: scene.id, text: scene.text, output: p('assets/narration', `${key}.wav`), metadata: p('.cache/narration', `${key}.alignment.json`)}));
  const jobFile = p('.cache/kokoro/jobs.json');
  await save(jobFile, {model: p('.cache/kokoro/kokoro-v1.0.onnx'), voices: p('.cache/kokoro/voices-v1.0.bin'), voice: config.voiceId, speed: config.speed, jobs});
  const output = await run(kokoroPython(), [p('automation/narration/kokoro-worker.py'), jobFile]);
  for (const line of output.split('\n').filter(l => l.startsWith('{'))) {try {log('local_synthesis_progress', JSON.parse(line) as Record<string, unknown>);} catch {/* Ignore library output. */}}
  for (const [key, scene] of pending) {
    const file = `narration/${key}.wav`;
    const alignment = await json<{duration: number; cues: Cue[]}>(p('.cache/narration', `${key}.alignment.json`));
    const duration = await audioDuration(localAsset(file));
    if (!alignment.cues.length || alignment.cues.some(c => c.start < 0 || c.end < c.start || c.end > duration + .15)) throw new Error('kokoro_alignment_invalid');
    await save(p('.cache/narration', `${key}.json`), {hash: key, sha256: await hashFile(localAsset(file)), file, duration, cues: alignment.cues, voiceId: config.voiceId, modelId: config.modelId, text: scene.text} satisfies Narration);
  }
  return {...estimate, generated: true};
}
