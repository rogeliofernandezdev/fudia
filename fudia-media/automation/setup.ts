import {copyFile, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {p, repo, exists, hashFile, save} from './lib';
import {videos} from '../src/config/catalog';

export async function setup() {
  const directories = ['assets/brand', 'assets/screenshots', 'assets/recordings', 'assets/narration', 'assets/music', 'assets/sound-effects', 'assets/subtitles', 'output/commercial', 'output/tutorials', 'output/social', 'output/thumbnails', 'output/previews', 'manifests/generated', 'storyboards', 'narration/commercial', 'narration/tutorials', 'narration/social', '.cache'];
  await Promise.all(directories.map(d => mkdir(p(d), {recursive: true})));
  const assets = [
    {source: 'foods-admin-web/public/assets/images/login-brand.png', output: 'logo.png'},
    {source: 'foods-admin-web/public/assets/images/logo-mark.png', output: 'mark.png'},
  ];
  for (const item of assets) await copyFile(path.join(repo, item.source), p('assets/brand', item.output));
  const stylesDir = path.join(repo, 'foods-admin-web/.next/static/css');
  let fontSource = '';
  if (await exists(stylesDir)) for (const file of await readdir(stylesDir)) {
    if (!file.endsWith('.css')) continue;
    const css = await readFile(path.join(stylesDir, file), 'utf8');
    const faces = [...css.matchAll(/@font-face\s*\{[^}]*\}/g)].map(m => m[0]);
    const latin = faces.find(face => face.includes('Plus Jakarta Sans') && /U\+(?:0000-00FF|00\?\?)/i.test(face));
    const name = latin?.match(/([\w.-]+\.woff2)/)?.[1];
    if (name) {fontSource = path.join(repo, 'foods-admin-web/.next/static/media', name); break;}
  }
  if (!fontSource || !await exists(fontSource)) throw new Error('official_jakarta_font_missing_build_frontend_or_supply_authorized_font');
  await copyFile(fontSource, p('assets/brand/jakarta.woff2'));
  const tokens = await readFile(path.join(repo, 'foods-admin-web/src/styles/variables.css'), 'utf8');
  const palette = Object.fromEntries(['primary-600', 'indigo-600', 'navigation-900', 'brand-600', 'digital-500', 'cloud-50'].map(token => [token, tokens.match(new RegExp(`--${token}:\\s*(#[0-9a-fA-F]+)`))?.[1]]));
  await save(p('manifests/generated/brand-provenance.json'), {assets: await Promise.all(assets.map(async a => ({...a, sha256: await hashFile(path.join(repo, a.source))}))), fontSource: path.relative(repo, fontSource), fontSha256: await hashFile(fontSource), palette, authority: 'foods-admin-web/docs/02_DESIGN_SYSTEM.md'});
  for (const video of videos.filter(v => v.group !== 'preview')) {
    const folder = video.group === 'commercial' ? p('narration/commercial') : p(`narration/${video.group}`, video.id);
    await mkdir(folder, {recursive: true});
    for (const scene of video.scenes) {
      // Scripts are editable source assets; setup never overwrites editorial work.
      const filename = path.join(folder, `${scene.id}.txt`);
      if (!await exists(filename)) await writeFile(filename, scene.text + '\n');
    }
    const storyboard = p('storyboards', `${video.id}.json`);
    if (!await exists(storyboard)) await save(storyboard, {id: video.id, title: video.name, status: 'pending_live_evidence', pendingReason: video.pendingReason, format: video.format, targetSeconds: video.targetSeconds, scenes: video.scenes});
  }
  return {assetsCopied: assets.length + 1, videoDefinitions: videos.length};
}
