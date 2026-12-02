import {mkdir, writeFile} from 'node:fs/promises';
import {p, hashFile, json, save, log, run} from '../automation/lib';
import {ffmpeg, audioDuration} from '../automation/postprocessing/ffmpeg';

// Original deterministic synthesis. No samples, external recordings or reference tracks.
async function generateMusic() {
  const sampleRate = 44100, bpm = 96, beat = 60 / bpm, seconds = 160;
  const frames = Math.round(seconds * sampleRate);
  const wav = Buffer.alloc(44 + frames * 4);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 4, 28);
  wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(frames * 4, 40);
  const chords = [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 69]];
  const frequency = (note: number) => 440 * 2 ** ((note - 69) / 12);
  let noiseState = 1729;
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate, bar = Math.floor(t / (beat * 4));
    const chord = chords[Math.floor(bar / 2) % chords.length]!;
    const barPosition = t % (beat * 8), envelope = Math.min(1, barPosition / .8, (beat * 8 - barPosition) / .8);
    let left = 0, right = 0;
    for (let n = 0; n < chord.length; n++) {
      const f = frequency(chord[n]!);
      left += Math.sin(2 * Math.PI * f * .998 * t + n * .4) * .028 * envelope;
      right += Math.sin(2 * Math.PI * f * 1.002 * t + n * .4) * .028 * envelope;
    }
    const bass = Math.sin(2 * Math.PI * frequency(chord[0]! - 24) * t) * .07;
    const tick = t % beat;
    const kick = Math.sin(2 * Math.PI * (48 * tick + 1.5 * (1 - Math.exp(-tick * 30)))) * Math.exp(-tick * 22) * .15;
    const notePosition = t % (beat / 2), noteIndex = Math.floor(t / (beat / 2)) % 8;
    const note = chord[[0, 2, 1, 3, 2, 1, 3, 2][noteIndex]! % chord.length]! + 12;
    const bell = Math.sin(2 * Math.PI * frequency(note) * notePosition) * Math.exp(-notePosition * 14) * .035;
    noiseState ^= noiseState << 13; noiseState ^= noiseState >>> 17; noiseState ^= noiseState << 5;
    const noise = (noiseState >>> 0) / 0xffffffff * 2 - 1;
    const hat = noise * Math.exp(-(t % (beat / 2)) * 100) * .012;
    const fade = Math.min(1, t / 2, (seconds - t) / 3);
    for (const [channel, pad] of [left, right].entries()) {
      const sample = Math.tanh((pad + bass + kick + bell + hat) * fade);
      wav.writeInt16LE(Math.round(sample * 32767), 44 + i * 4 + channel * 2);
    }
  }
  await mkdir(p('assets/music'), {recursive: true});
  const wavFile = p('assets/music/fudia-original-bed.wav');
  const file = 'music/fudia-original-bed.mp3';
  await writeFile(wavFile, wav);
  await run(ffmpeg(), ['-y', '-hide_banner', '-i', wavFile, '-codec:a', 'libmp3lame', '-b:a', '192k', p('assets', file)]);
  const license = {file, sha256: await hashFile(p('assets', file)), commercialUse: true, evidence: 'assets/licenses/fudia-original-bed.md', provenance: 'Original synthesis from scripts/generate-music.ts; no third-party samples', duration: await audioDuration(p('assets', file))};
  const licenses = await json<{file: string; sha256: string; commercialUse: boolean; evidence: string}[]>(p('manifests/licenses.json'), []);
  await save(p('manifests/licenses.json'), [...licenses.filter(item => item.file !== file), license]);
  log('original_music_generated', {file, seconds: license.duration, bpm});
}
generateMusic().catch(() => {log('music_generation_failed'); process.exitCode = 1;});
