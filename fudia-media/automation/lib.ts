import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdir, readFile, writeFile, rename, access} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import dotenv from 'dotenv';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const repo = path.dirname(root);
dotenv.config({path: path.join(root, '.env'), quiet: true});
export const p = (...parts: string[]) => path.join(root, ...parts);
export const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const hashFile = async (file: string) => hash(await readFile(file));
export const exists = async (file: string) => access(file).then(() => true, () => false);
export async function json<T>(file: string, fallback?: T): Promise<T> {
  try {return JSON.parse(await readFile(file, 'utf8')) as T;}
  catch (error) {if (fallback !== undefined && (error as NodeJS.ErrnoException).code === 'ENOENT') return fallback; throw error;}
}
export async function save(file: string, value: unknown) {
  await mkdir(path.dirname(file), {recursive: true});
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2) + '\n');
  await rename(temp, file);
}
export function localAsset(file: string) {
  const resolved = path.resolve(p('assets'), file);
  if (!resolved.startsWith(p('assets') + path.sep)) throw new Error('asset_outside_root');
  return resolved;
}
export function log(event: string, data: Record<string, unknown> = {}) {
  // Only explicitly selected non-sensitive fields reach stdout.
  process.stdout.write(JSON.stringify({time: new Date().toISOString(), event, ...data}) + '\n');
}
export function redact(value: string) {
  let result = value;
  for (const [key, secret] of Object.entries(process.env)) if (/PASSWORD|API_KEY|_EMAIL|BASE_URL|QR_URL|ORGANIZATION_ID|LOCATION_ID/.test(key) && secret && secret.length > 3) result = result.replaceAll(secret, '[redacted]');
  return result.replace(/https?:\/\/[^\s'"<>]+/g, '[redacted-url]').replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[redacted-email]');
}
export function run(command: string, args: string[], cwd = root): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {cwd, windowsHide: true, shell: false});
    let stdout = '', stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {stdout += chunk.toString();});
    child.stderr.on('data', (chunk: Buffer) => {stderr += chunk.toString();});
    child.on('error', () => reject(new Error('process_unavailable')));
    child.on('close', code => code === 0 ? resolve(stdout + stderr) : reject(new Error(`process_failed_${code}`, {cause: {command: path.basename(command), stderr: redact(stderr).slice(-6000)}})));
  });
}
export async function retryRead<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 0; ; i++) {
    try {return await operation();} catch (error) {
      if (i + 1 >= attempts) throw error;
      await new Promise(resolve => setTimeout(resolve, 400 * 2 ** i));
    }
  }
}
export const env = (key: string) => process.env[key]?.trim() ?? '';
export function requireEnv(...keys: string[]) {
  const missing = keys.filter(key => !env(key));
  if (missing.length) throw new Error(`missing_configuration:${missing.join(',')}`);
}
export async function commit() {
  return (await run('git', ['rev-parse', 'HEAD'], repo)).trim();
}
