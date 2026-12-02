import {spawn} from 'node:child_process';
import {p, run, save, log, redact} from '../automation/lib';
import {ffmpeg, audioDuration} from '../automation/postprocessing/ffmpeg';

async function main() {
  const animated = process.argv.includes('--animated');
  const basename = animated ? 'ryan-qwen3-spanish-animated' : 'ryan-qwen3-spanish';
  // The local model never receives the restaurant or ElevenLabs credentials.
  const childEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/FUDIA_|ELEVENLABS_|API_KEY|PASSWORD|TOKEN/i.test(key)));
  await new Promise<void>((resolve, reject) => {
    const child = spawn(p('.cache/qwen-python/Scripts/python.exe'), [p('automation/narration/qwen-sample.py'), ...(animated ? ['--animated'] : [])], {cwd: p(), env: childEnv, windowsHide: true, shell: false});
    let pending = '', stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      pending += chunk.toString();
      const lines = pending.split('\n'); pending = lines.pop() ?? '';
      for (const line of lines) if (line.startsWith('{')) process.stdout.write(line + '\n');
    });
    child.stderr.on('data', (chunk: Buffer) => {stderr = (stderr + chunk.toString()).slice(-10000);});
    child.on('error', () => reject(new Error('qwen_python_unavailable')));
    child.on('close', async code => {
      if (code === 0) resolve();
      else {await save(p('.cache/qwen-sample-error.json'), {code, message: redact(stderr)}); reject(new Error('qwen_sample_failed_see_private_report'));}
    });
  });
  const output = p(`output/previews/${basename}.mp3`);
  // Tempo changes preserve pitch; the expressive punctuation is synthesized anew.
  const filter = `${animated ? 'atempo=1.08,' : ''}loudnorm=I=-16:TP=-1.5:LRA=11`;
  await run(ffmpeg(), ['-y', '-hide_banner', '-i', p(`output/previews/${basename}-raw.wav`), '-af', filter, '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '192k', output]);
  await save(p(`output/previews/${basename}.delivery.json`), {speaker: 'Ryan', animated, tempo: animated ? 1.08 : 1, filter, seconds: await audioDuration(output)});
  log('ryan_sample_ready', {file: `output/previews/${basename}.mp3`, seconds: await audioDuration(output)});
}
main().catch(error => {log('qwen_sample_failed', {code: error instanceof Error ? error.message : 'unknown'}); process.exitCode = 1;});
