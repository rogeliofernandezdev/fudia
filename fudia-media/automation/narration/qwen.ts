import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {z} from 'zod';
import {env, p, json, save, hash, hashFile, exists, localAsset, run, log, redact} from '../lib';
import {audioDuration, ffmpeg} from '../postprocessing/ffmpeg';
import type {Narration, SceneSpec, VideoSpec, Cue} from '../../src/config/types';

export const QWEN_MODEL = 'Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice';
export const QWEN_REVISION = '85e237c12c027371202489a0ec509ded67b5e4b5';
export function qwenConfig() {
  return {voiceId: z.literal('Ryan').parse(env('QWEN_VOICE') || 'Ryan'), tempo: z.coerce.number().min(.8).max(1.2).parse(env('QWEN_TEMPO') || 1.08), modelId: QWEN_MODEL, revision: QWEN_REVISION, engine: 'qwen-tts@0.1.1', language: 'Spanish', seed: 43, topP: .9, temperature: .8, maxNewTokens: 512, captions: 'measured-phrase-v1'};
}
export const qwenHash = (text: string) => hash(JSON.stringify({provider: 'qwen', text, ...qwenConfig(), output: 'pcm16-48000-loudnorm-v1'}));
export const qwenPython = () => env('QWEN_PYTHON') || p('.cache/qwen-python/Scripts/python.exe');
export async function checkQwen() {
  const config = qwenConfig();
  if (!await exists(qwenPython())) throw new Error('qwen_python_setup_required');
  const proof = await json<{model: string; revision: string; verified: boolean; files: {file: string; sha256: string}[]} | null>(p('.cache/qwen-model/fudia-model-provenance.json'), null);
  if (!proof?.verified || proof.model !== QWEN_MODEL || proof.revision !== QWEN_REVISION || !proof.files?.length) throw new Error('qwen_verified_model_required');
  for (const file of proof.files) if (!await exists(p('.cache/qwen-model', file.file))) throw new Error('qwen_model_file_missing');
  return {available: true, ...config};
}
export function validateQwenCues(cues: Cue[], duration: number) {
  if (!cues.length || !Number.isFinite(duration) || duration <= 0 || cues.some((c, i) => !c.text.trim() || !Number.isFinite(c.start) || !Number.isFinite(c.end) || c.start < 0 || c.end <= c.start || c.end > duration + .05 || (i > 0 && c.start < cues[i - 1]!.end - .001))) throw new Error('qwen_alignment_invalid');
}
export async function cachedQwen(scene: SceneSpec): Promise<Narration | undefined> {
  if (!scene.text) return undefined;
  const key = qwenHash(scene.text), config = qwenConfig();
  const data = await json<Narration | null>(p('.cache/narration', `${key}.json`), null);
  if (!data || data.hash !== key || data.text !== scene.text || data.voiceId !== config.voiceId || data.modelId !== config.modelId || !await exists(localAsset(data.file)) || data.sha256 !== await hashFile(localAsset(data.file))) return undefined;
  validateQwenCues(data.cues, data.duration);
  return data;
}
async function publish(key: string, scene: SceneSpec, raw: string, cues: Cue[]) {
  const config = qwenConfig(), file = `narration/${key}.wav`;
  await run(ffmpeg(), ['-y', '-hide_banner', '-i', raw, '-af', `atempo=${config.tempo},loudnorm=I=-16:TP=-1.5:LRA=11`, '-ar', '48000', '-c:a', 'pcm_s16le', localAsset(file)]);
  const duration = await audioDuration(localAsset(file));
  const adjusted = cues.map(c => ({...c, start: c.start / config.tempo, end: Math.min(duration, c.end / config.tempo)}));
  validateQwenCues(adjusted, duration);
  await save(p('.cache/narration', `${key}.json`), {hash: key, sha256: await hashFile(localAsset(file)), file, duration, cues: adjusted, voiceId: config.voiceId, modelId: config.modelId, text: scene.text} satisfies Narration);
  log('qwen_narration_ready', {scene: scene.id, seconds: duration});
}
async function reuseApprovedSample(key: string, scene: SceneSpec) {
  const sample = await json<{text: string; speaker: string; revision: string; seed: number; topP: number; temperature: number; audioSha256: string; seconds: number} | null>(p('output/previews/ryan-qwen3-spanish-animated.json'), null);
  const raw = p('output/previews/ryan-qwen3-spanish-animated-raw.wav'), config = qwenConfig();
  if (!sample || sample.text !== scene.text || sample.speaker !== config.voiceId || sample.revision !== config.revision || sample.seed !== config.seed || sample.topP !== config.topP || sample.temperature !== config.temperature || !await exists(raw) || sample.audioSha256 !== await hashFile(raw)) return false;
  await publish(key, scene, raw, [{text: scene.text, start: 0, end: sample.seconds}]);
  log('qwen_approved_sample_reused', {scene: scene.id});
  return true;
}
export async function narrateQwen(videos: VideoSpec[], sceneId?: string, generate = false) {
  const unique = new Map<string, SceneSpec>();
  for (const video of videos) {
    if (video.pendingReason) throw new Error(`script_not_verified:${video.id}`);
    for (const scene of video.scenes.filter(s => !sceneId || s.id === sceneId)) if (scene.text) unique.set(qwenHash(scene.text), scene);
  }
  if (!unique.size) throw new Error('narration_selection_empty');
  const pending: [string, SceneSpec][] = [];
  for (const entry of unique) if (!await cachedQwen(entry[1])) pending.push(entry);
  const estimate = {provider: 'qwen', voice: 'Ryan', scenes: unique.size, pending: pending.length, characters: pending.reduce((n, [, s]) => n + s.text.length, 0), cached: unique.size - pending.length, apiCalls: 0, generated: false};
  log('local_narration_plan', estimate);
  await save(p('manifests/generated/narration-estimate.json'), estimate);
  if (!generate || !pending.length) return estimate;
  const config = await checkQwen();
  for (const folder of ['assets/narration', '.cache/narration', '.cache/qwen']) await mkdir(p(folder), {recursive: true});
  const jobs: {id: string; key: string; text: string; output: string; metadata: string}[] = [];
  for (const [key, scene] of pending) {
    if (await reuseApprovedSample(key, scene)) continue;
    const raw = p('.cache/qwen', `${key}.wav`), metadata = p('.cache/qwen', `${key}.alignment.json`);
    const stored = await json<{key: string; audioSha256: string; cues: Cue[]} | null>(metadata, null);
    if (stored?.key === key && await exists(raw) && stored.audioSha256 === await hashFile(raw)) {await publish(key, scene, raw, stored.cues); continue;}
    jobs.push({id: scene.id, key, text: scene.text, output: raw, metadata});
  }
  if (!jobs.length) return {...estimate, generated: true};
  const jobFile = p('.cache/qwen', `jobs-${process.pid}.json`);
  await save(jobFile, {...config, model: p('.cache/qwen-model'), jobs});
  // Only public narration data reaches the local model process.
  const childEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/FUDIA_|ELEVENLABS_|API_KEY|PASSWORD|TOKEN/i.test(name)));
  await new Promise<void>((resolve, reject) => {
    const child = spawn(qwenPython(), [p('automation/narration/qwen-worker.py'), jobFile], {cwd: p(), env: childEnv, windowsHide: true, shell: false});
    let pendingOutput = '', stderr = '';
    let processing = Promise.resolve();
    child.stdout.on('data', (chunk: Buffer) => {
      pendingOutput += chunk.toString();
      const lines = pendingOutput.split('\n'); pendingOutput = lines.pop() ?? '';
      for (const line of lines.filter(l => l.startsWith('{'))) {
        try {
          const progress = JSON.parse(line) as {event: string; key?: string; id?: string; seconds?: number; phrase?: number; phrases?: number};
          log('qwen_synthesis_progress', progress);
          if (progress.event === 'qwen_scene_generated') processing = processing.then(async () => {
            const job = jobs.find(j => j.key === progress.key);
            if (!job) throw new Error('qwen_unknown_job');
            const scene = unique.get(job.key)!;
            const data = await json<{key: string; audioSha256: string; cues: Cue[]}>(job.metadata);
            if (data.key !== job.key || await hashFile(job.output) !== data.audioSha256) throw new Error('qwen_generated_audio_hash_mismatch');
            await publish(job.key, scene, job.output, data.cues);
          });
          void processing.catch(() => { /* Propagated after the worker closes. */ });
        } catch {/* Ignore non-JSON dependency output. */}
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {stderr = (stderr + chunk.toString()).slice(-12000);});
    child.on('error', () => reject(new Error('qwen_python_unavailable')));
    child.on('close', code => {
      void processing.then(async () => {
        if (code === 0) resolve();
        else {await save(p('.cache/qwen/error.json'), {code, message: redact(stderr)}); reject(new Error('qwen_generation_failed_see_private_report'));}
      }).catch(reject);
    });
  });
  for (const [, scene] of pending) if (!await cachedQwen(scene)) throw new Error(`qwen_scene_not_published:${scene.id}`);
  return {...estimate, generated: true};
}
