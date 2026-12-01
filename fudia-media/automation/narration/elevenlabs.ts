import {mkdir, writeFile} from 'node:fs/promises';
import {z} from 'zod';
import {env, requireEnv, hash, hashFile, p, json, exists, save, log, localAsset, retryRead} from '../lib';
import {audioDuration} from '../postprocessing/ffmpeg';
import {alignedCues} from './subtitles';
import type {Narration, SceneSpec, VideoSpec} from '../../src/config/types';

export const voiceSettings = {stability: .5, similarity_boost: .75, style: .15, use_speaker_boost: true, speed: .96};
export const JAMIE = 'rWZLboo7HbquDe37BYTg';
export function narrationHash(text: string, voiceId: string, modelId: string) {
  return hash(JSON.stringify({text, voiceId, modelId, voiceSettings, outputFormat: 'mp3_44100_128', language: 'es'}));
}
export function voiceConfig() {
  const voiceId = env('ELEVENLABS_VOICE_ID') || JAMIE;
  if (voiceId !== JAMIE) throw new Error('jamie_voice_required');
  return {voiceId, modelId: env('ELEVENLABS_MODEL_ID') || 'eleven_multilingual_v2'};
}
const voiceUrl = 'https://api.elevenlabs.io/v1';
async function apiGet(route: string) {
  return retryRead(async () => {
    const response = await fetch(voiceUrl + route, {headers: {'xi-api-key': env('ELEVENLABS_API_KEY')}, signal: AbortSignal.timeout(30000)});
    if (!response.ok) throw new Error(`elevenlabs_read_failed_${response.status}`);
    return response.json() as Promise<unknown>;
  });
}
export async function checkVoice() {
  requireEnv('ELEVENLABS_API_KEY');
  const {voiceId, modelId} = voiceConfig();
  const voice = z.object({voice_id: z.string(), name: z.string()}).parse(await apiGet(`/voices/${voiceId}`));
  if (voice.voice_id !== JAMIE || !voice.name.toLowerCase().includes('jamie')) throw new Error('jamie_voice_not_available');
  const models = z.array(z.object({model_id: z.string(), can_do_text_to_speech: z.boolean(), languages: z.array(z.object({language_id: z.string()}))})).parse(await apiGet('/models'));
  if (!models.some(m => m.model_id === modelId && m.can_do_text_to_speech && m.languages.some(l => l.language_id === 'es'))) throw new Error('model_spanish_tts_unavailable');
  return {voiceId, modelId, available: true};
}
export async function cachedNarration(scene: SceneSpec): Promise<Narration | undefined> {
  if (!scene.text) return undefined;
  const {voiceId, modelId} = voiceConfig();
  const key = narrationHash(scene.text, voiceId, modelId);
  const metadata = await json<Narration | null>(p('.cache/narration', `${key}.json`), null);
  return metadata && metadata.text === scene.text && metadata.voiceId === voiceId && metadata.modelId === modelId && await exists(localAsset(metadata.file)) && metadata.sha256 === await hashFile(localAsset(metadata.file)) ? metadata : undefined;
}
export async function narrate(videos: VideoSpec[], sceneId?: string, generate = false) {
  const unique = new Map<string, SceneSpec>();
  for (const video of videos) {
    if (video.pendingReason) throw new Error(`script_not_verified:${video.id}`);
    for (const scene of video.scenes.filter(s => !sceneId || s.id === sceneId)) if (scene.text) unique.set(narrationHash(scene.text, voiceConfig().voiceId, voiceConfig().modelId), scene);
  }
  if (!unique.size) throw new Error('narration_selection_empty');
  const pending: [string, SceneSpec][] = [];
  for (const [key, scene] of unique) if (!await cachedNarration(scene)) pending.push([key, scene]);
  const characters = pending.reduce((sum, [, scene]) => sum + scene.text.length, 0);
  const estimate = {scenes: unique.size, pending: pending.length, characters, cached: unique.size - pending.length, generated: false};
  log('narration_cost_estimate', estimate);
  await save(p('manifests/generated/narration-estimate.json'), estimate);
  if (!generate || !pending.length) return estimate;
  const budget = z.coerce.number().int().min(0).max(100000).parse(env('ELEVENLABS_MAX_CHARACTERS') || 5000);
  if (characters > budget) throw new Error('narration_character_budget_exceeded');
  const config = await checkVoice();
  await mkdir(p('assets/narration'), {recursive: true});
  for (const [key, scene] of pending) {
    // Intentionally no automatic POST retry: uncertain outcomes can consume credits twice.
    const response = await fetch(`${voiceUrl}/text-to-speech/${config.voiceId}/with-timestamps?output_format=mp3_44100_128`, {method: 'POST', headers: {'xi-api-key': env('ELEVENLABS_API_KEY'), 'Content-Type': 'application/json'}, body: JSON.stringify({text: scene.text, model_id: config.modelId, language_code: 'es', voice_settings: voiceSettings}), signal: AbortSignal.timeout(120000)});
    if (!response.ok) throw new Error(`elevenlabs_generation_failed_${response.status}`);
    const result = z.object({audio_base64: z.string(), alignment: z.object({characters: z.array(z.string()), character_start_times_seconds: z.array(z.number()), character_end_times_seconds: z.array(z.number())})}).parse(await response.json());
    const file = `narration/${key}.mp3`;
    await writeFile(localAsset(file), Buffer.from(result.audio_base64, 'base64'));
    const duration = await audioDuration(localAsset(file));
    const cues = alignedCues(result.alignment);
    if (cues.some(cue => cue.end > duration + .15)) throw new Error('alignment_exceeds_audio');
    await save(p('.cache/narration', `${key}.json`), {hash: key, sha256: await hashFile(localAsset(file)), file, duration, cues, text: scene.text, voiceId: config.voiceId, modelId: config.modelId} satisfies Narration);
    log('narration_generated', {scene: scene.id, characters: scene.text.length});
  }
  return {...estimate, generated: true};
}
