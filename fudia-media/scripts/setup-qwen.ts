import {createHash} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {Readable, Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
import {p, exists, hashFile, log, retryRead, save} from '../automation/lib';

type ModelFile = {rfilename: string; blobId: string; size: number; lfs?: {sha256: string; size: number}};
const model = 'Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice';
const directory = p('.cache/qwen-model');
const response = await fetch(`https://huggingface.co/api/models/${model}?blobs=true`, {signal: AbortSignal.timeout(30000)});
if (!response.ok) throw new Error('qwen_model_metadata_unavailable');
const metadata = await response.json() as {sha: string; siblings: ModelFile[]};
const files = metadata.siblings.filter(file => /\.(json|txt|safetensors)$/.test(file.rfilename));
await mkdir(directory, {recursive: true});
const validFile = async (file: ModelFile, output: string) => {
  if (!await exists(output)) return false;
  if (file.lfs) return await hashFile(output) === file.lfs.sha256;
  const data = await readFile(output);
  return createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex') === file.blobId;
};
log('qwen_download_plan', {files: files.length, megabytes: Math.round(files.reduce((n, f) => n + f.size, 0) / 1048576)});
for (let i = 0; i < files.length; i += 2) {
  await Promise.all(files.slice(i, i + 2).map(async file => {
    const output = path.resolve(directory, file.rfilename);
    if (!output.startsWith(directory + path.sep)) throw new Error('qwen_model_path_invalid');
    if (await validFile(file, output)) {log('qwen_file_cache_hit', {file: file.rfilename}); return;}
    await mkdir(path.dirname(output), {recursive: true});
    await retryRead(async () => {
      const download = await fetch(`https://huggingface.co/${model}/resolve/${metadata.sha}/${file.rfilename}`, {signal: AbortSignal.timeout(900000)});
      if (!download.ok || !download.body) throw new Error(`qwen_file_download_failed_${download.status}`);
      let count = 0, previous = -1;
      const progress = new Transform({transform(chunk: Buffer, _encoding, done) {
        count += chunk.length;
        const part = Math.floor(count / file.size * 10);
        if (file.size > 10000000 && part > previous) {previous = part; log('qwen_download_progress', {file: file.rfilename, percent: Math.min(100, part * 10)});}
        done(null, chunk);
      }});
      await pipeline(Readable.fromWeb(download.body as never), progress, createWriteStream(output + '.part'));
      if (!await validFile(file, output + '.part')) throw new Error('qwen_file_checksum_mismatch');
      await rename(output + '.part', output);
    });
    log('qwen_file_downloaded', {file: file.rfilename});
  }));
}
await writeFile(path.join(directory, 'fudia-model-provenance.json'), JSON.stringify({model, revision: metadata.sha, license: 'Apache-2.0', verified: true, files: await Promise.all(files.map(async file => ({file: file.rfilename, sha256: await hashFile(path.join(directory, file.rfilename))})))}, null, 2));
await save(p('manifests/generated/qwen-provenance.json'), {model, revision: metadata.sha, license: 'Apache-2.0', verifiedFiles: files.length});
log('qwen_model_ready');
