import {exists, env, p, json, save} from './lib';
import {demoConfig, videoConfig} from './config';
import {probe, ffmpeg, ffprobe} from './postprocessing/ffmpeg';
import {run} from './lib';
import {checkNarration, narrationProvider} from './narration/provider';
import {videos} from '../src/config/catalog';
import type {Capture, VideoSpec} from '../src/config/types';

export async function validate(online = false, selection: VideoSpec[] = [videos.find(v => v.id === 'commercial')!]) {
  const blockers: string[] = [], passed: string[] = [];
  try {videoConfig(); passed.push('video_configuration');} catch {blockers.push('video_configuration');}
  for (const asset of ['logo.png', 'mark.png', 'jakarta.woff2']) (await exists(p('assets/brand', asset)) ? passed : blockers).push(`brand:${asset}`);
  for (const [label, binary] of [['ffmpeg', ffmpeg()], ['ffprobe', ffprobe()]] as const) {
    try {await run(binary, ['-version']); passed.push(label);} catch {blockers.push(label);}
  }
  try {demoConfig(); passed.push('demo_scope_configuration');} catch {blockers.push('demo_scope_configuration');}
  for (const role of ['ADMIN', 'WAITER', 'KITCHEN', 'CASHIER']) if (!env(`FUDIA_DEMO_${role}_EMAIL`) || !env(`FUDIA_DEMO_${role}_PASSWORD`)) blockers.push(`credentials:${role.toLowerCase()}`);
  if (!env('FUDIA_DEMO_TABLE_QR_URL')) blockers.push('demo_table_qr');
  const provider = narrationProvider();
  if (provider === 'elevenlabs' && !env('ELEVENLABS_API_KEY')) blockers.push('elevenlabs_api_key');
  else if (online || provider !== 'elevenlabs') {try {await checkNarration(); passed.push(`narration_ready:${provider}`);} catch {blockers.push(`narration_setup:${provider}`);}}
  const captures = await json<Capture[]>(p('.cache/captures.json'), []);
  const required = [...new Set(selection.flatMap(video => video.scenes.flatMap(s => s.captures)))];
  const missingCaptures = required.filter(id => !captures.some(c => c.id === id && c.verified));
  if (missingCaptures.length) blockers.push('commercial_live_evidence');
  if (!env('MEDIA_MUSIC_FILE')) blockers.push('licensed_music_pending');
  const result = {checkedAt: new Date().toISOString(), videos: selection.map(video => video.id), readyForFinal: blockers.length === 0, passed, blockers, missingCaptures, nativePayCapture: 'pending_authorized_android_capture', manualQA: [`Pronunciación ${provider === 'qwen' ? 'Ryan' : provider === 'kokoro' ? 'Kokoro' : 'Jamie'}: Fudia, Yape, Plin, QR, Kárdex, delivery`, 'Continuidad y montos entre roles', 'Privacidad de todos los frames', 'Legibilidad a resolución final', 'Música autorizada y mezcla final']};
  await save(p('manifests/generated/validation.json'), result);
  return result;
}
export {probe};
