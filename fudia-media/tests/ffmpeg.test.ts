import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {ffmpeg, normalize, probe, verifyVideo} from '../automation/postprocessing/ffmpeg';
import {p, run} from '../automation/lib';

test('real FFmpeg encode, two-pass normalization, probe and complete decode', {timeout: 120000}, async () => {
  const dir = p('.cache/tests');
  await mkdir(dir, {recursive: true});
  const input = p('.cache/tests/technical-pattern.mp4'), output = p('.cache/tests/technical-pattern-final.mp4');
  // A technical test pattern and sine tone, never used as product or narration material.
  await run(ffmpeg(), ['-y', '-f', 'lavfi', '-i', 'color=c=white:s=390x844:r=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', input]);
  await normalize(input, output);
  const result = await probe(output);
  assert.equal(result.streams.find(s => s.codec_type === 'video')?.width, 390);
  const checks = await verifyVideo(output, {width: 390, height: 844, fps: 30, duration: 1, audio: true});
  assert.ok(Object.values(checks).every(Boolean));
});
