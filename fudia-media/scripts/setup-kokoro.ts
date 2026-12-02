import {mkdir, rename, writeFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createWriteStream} from 'node:fs';
import {p, hashFile, exists, save, log, retryRead} from '../automation/lib';

const files = [
  {name: 'kokoro-v1.0.onnx', sha256: 'beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a'},
  {name: 'voices-v1.0.bin', sha256: 'bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d'},
];
await mkdir(p('.cache/kokoro'), {recursive: true});
for (const file of files) {
  const output = p('.cache/kokoro', file.name);
  if (await exists(output) && await hashFile(output) === file.sha256) {log('kokoro_model_cache_hit', {file: file.name}); continue;}
  await retryRead(async () => {
    const response = await fetch(`https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/${file.name}`, {signal: AbortSignal.timeout(300000)});
    if (!response.ok || !response.body) throw new Error('kokoro_download_failed');
    await pipeline(Readable.fromWeb(response.body as never), createWriteStream(`${output}.part`));
    if (await hashFile(`${output}.part`) !== file.sha256) throw new Error('kokoro_model_checksum_mismatch');
    await rename(`${output}.part`, output);
  });
  log('kokoro_model_downloaded', {file: file.name});
}
await writeFile(p('.cache/kokoro/requirements.txt'), 'kokoro-onnx==0.6.1\nsoundfile==0.13.1\n');
await save(p('manifests/generated/kokoro-provenance.json'), {engine: 'kokoro-onnx@0.6.1', model: 'hexgrad/Kokoro-82M v1.0', modelLicense: 'Apache-2.0', engineLicense: 'MIT', source: 'https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.1', files});
