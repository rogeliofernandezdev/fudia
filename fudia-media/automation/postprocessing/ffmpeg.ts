import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import {env, run, p, save} from '../lib';
export const ffmpeg = () => env('FFMPEG_PATH') || ffmpegStatic || 'ffmpeg';
export const ffprobe = () => env('FFPROBE_PATH') || ffprobeStatic.path;
export type Probe = {streams: {codec_type: string; codec_name: string; width?: number; height?: number; avg_frame_rate?: string; sample_rate?: string}[]; format: {duration: string; size: string}};
export const probe = async (file: string): Promise<Probe> => JSON.parse(await run(ffprobe(), ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file])) as Probe;
export async function audioDuration(file: string) {
  const result = await probe(file);
  const duration = Number(result.format.duration);
  if (!result.streams.some(s => s.codec_type === 'audio') || !Number.isFinite(duration) || duration <= 0) throw new Error('invalid_narration_audio');
  return duration;
}
export async function normalize(input: string, output: string, targetFps?: number) {
  const media = await probe(input);
  // Measure the same signal that will be normalized, including the fades.
  // Fading after normalization changes integrated loudness on short clips.
  const fades = `afade=t=in:st=0:d=0.3,afade=t=out:st=${Math.max(0, Number(media.format.duration) - .45)}:d=0.45`;
  const measurement = await run(ffmpeg(), ['-hide_banner', '-i', input, '-vn', '-af', `${fades},loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-']);
  const object = measurement.match(/\{\s*"input_i"[\s\S]*?\}/)?.[0];
  if (!object) throw new Error('loudness_measurement_missing');
  const m = JSON.parse(object) as Record<string, string>;
  for (const key of ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset']) if (!Number.isFinite(Number(m[key]))) throw new Error('invalid_loudness_measurement');
  const filter = `loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=json`;
  const video = media.streams.find(s => s.codec_type === 'video');
  const [n, d] = (video?.avg_frame_rate ?? '0/1').split('/').map(Number);
  const needsCfr = targetFps !== undefined && Math.abs(n! / d! - targetFps) > .01;
  const videoArgs = needsCfr ? ['-vf', `fps=${targetFps}`, '-fps_mode', 'cfr', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18'] : ['-c:v', 'copy'];
  // Narration starts after .4 s and leaves at least .6 s at the end. These
  // short fades soften only the musical lead-in/tail, preserving spoken words.
  const finalFilter = `${fades},${filter}`;
  await run(ffmpeg(), ['-y', '-hide_banner', '-i', input, '-map', '0:v:0', '-map', '0:a:0', ...videoArgs, '-af', finalFilter, '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output]);
}
export async function mixMusic(input: string, music: string, output: string) {
  const filter = '[0:a]asplit=2[voice][sidechain];[1:a]volume=0.18[music];[music][sidechain]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=300[ducked];[voice][ducked]amix=inputs=2:duration=first:normalize=0[mixed]';
  await run(ffmpeg(), ['-y', '-hide_banner', '-i', input, '-stream_loop', '-1', '-i', music, '-filter_complex', filter, '-map', '0:v:0', '-map', '[mixed]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', output]);
}
export async function verifyVideo(file: string, expected: {width: number; height: number; fps: number; duration: number; audio: boolean}) {
  const result = await probe(file);
  const video = result.streams.find(s => s.codec_type === 'video');
  const audio = result.streams.find(s => s.codec_type === 'audio');
  const [numerator, denominator] = (video?.avg_frame_rate ?? '0/1').split('/').map(Number);
  const fps = numerator! / denominator!;
  const checks = {resolution: video?.width === expected.width && video?.height === expected.height, fps: Math.abs(fps - expected.fps) < .01, codec: video?.codec_name === 'h264', audio: !expected.audio || audio?.codec_name === 'aac', duration: Math.abs(Number(result.format.duration) - expected.duration) < .2};
  // Decode the complete file, rather than trusting its container metadata.
  await run(ffmpeg(), ['-v', 'error', '-xerror', '-i', file, '-f', 'null', '-']);
  let loudness: Record<string, unknown> | undefined;
  if (expected.audio) {
    const measured = await run(ffmpeg(), ['-hide_banner', '-i', file, '-vn', '-af', 'loudnorm=I=-16:TP=-1.5:print_format=json', '-f', 'null', '-']);
    const raw = measured.match(/\{\s*"input_i"[\s\S]*?\}/)?.[0];
    if (raw) loudness = JSON.parse(raw) as Record<string, unknown>;
    if (!loudness || Math.abs(Number(loudness.input_i) + 16) > 1 || Number(loudness.input_tp) > -1) throw new Error('final_audio_outside_target');
  }
  if (Object.values(checks).some(value => !value)) throw new Error('technical_video_validation_failed');
  await save(p('manifests/generated', `${file.split(/[\\/]/).pop()}.verification.json`), {checks, loudness, probe: result, decoded: true, visualReview: 'pending', functionalReview: 'pending', pronunciationReview: expected.audio ? 'pending' : 'not_applicable'});
  return checks;
}
