import {env} from '../lib';
import * as elevenlabs from './elevenlabs';
import * as kokoro from './kokoro';
import * as qwen from './qwen';
import type {SceneSpec, VideoSpec} from '../../src/config/types';
export function narrationProvider() {
  const provider = env('NARRATION_PROVIDER') || 'elevenlabs';
  if (provider !== 'kokoro' && provider !== 'elevenlabs' && provider !== 'qwen') throw new Error('unsupported_narration_provider');
  return provider;
}
export const cachedNarration = (scene: SceneSpec) => narrationProvider() === 'qwen' ? qwen.cachedQwen(scene) : narrationProvider() === 'kokoro' ? kokoro.cachedKokoro(scene) : elevenlabs.cachedNarration(scene);
export const narrate = (videos: VideoSpec[], sceneId?: string, generate = false) => narrationProvider() === 'qwen' ? qwen.narrateQwen(videos, sceneId, generate) : narrationProvider() === 'kokoro' ? kokoro.narrateKokoro(videos, sceneId, generate) : elevenlabs.narrate(videos, sceneId, generate);
export const checkNarration = () => narrationProvider() === 'qwen' ? qwen.checkQwen() : narrationProvider() === 'kokoro' ? kokoro.checkKokoro() : elevenlabs.checkVoice();
