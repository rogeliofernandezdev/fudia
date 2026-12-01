import {readFile} from 'node:fs/promises';
import type {VideoSpec} from '../src/config/types';
import {p, exists} from './lib';

/** Editable scene scripts override the initial catalog after setup exports them. */
export async function loadEditorial(video: VideoSpec): Promise<VideoSpec> {
  if (video.group === 'preview') return video;
  const folder = video.group === 'commercial' ? p('narration/commercial') : p(`narration/${video.group}`, video.id);
  const scenes = await Promise.all(video.scenes.map(async scene => {
    const file = `${folder}/${scene.id}.txt`;
    const text = await exists(file) ? (await readFile(file, 'utf8')).trim() : scene.text;
    if (!text) throw new Error('narration_script_empty');
    return {...scene, text};
  }));
  return {...video, scenes};
}
