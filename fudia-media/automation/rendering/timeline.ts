import type {Timeline, TimelineScene, VideoSpec, Capture, Cue, Focus} from '../../src/config/types';
import {cachedNarration} from '../narration/provider';
import {videoConfig} from '../config';
import {exists, hashFile, localAsset, json, p, env} from '../lib';

export function sceneFrames(audioDuration: number, minimumSeconds: number, fps: number) {
  if (![audioDuration, minimumSeconds, fps].every(Number.isFinite) || audioDuration < 0 || minimumSeconds <= 0 || fps < 1) throw new Error('invalid_timeline_input');
  // Audio begins after the entrance and finishes before the fade out.
  return Math.ceil(Math.max(minimumSeconds, audioDuration + 1) * fps);
}
export function validateFocus(focus: Focus, width: number, height: number) {
  if (![focus.x, focus.y, focus.width, focus.height].every(Number.isFinite) || focus.x < 0 || focus.y < 0 || focus.width < 50 || focus.height < 50 || focus.x + focus.width > width || focus.y + focus.height > height) throw new Error('invalid_visual_framing');
}
export async function timeline(spec: VideoSpec, options: {preview?: boolean; subtitles?: boolean; scene?: string} = {}): Promise<Timeline> {
  if (spec.pendingReason && !options.preview) throw new Error(`video_pending:${spec.id}`);
  const {width, height, fps} = videoConfig();
  const size = spec.format === 'vertical' ? {width: 1080, height: 1920} : spec.format === 'square' ? {width: 1080, height: 1080} : {width, height};
  const captures = await json<Capture[]>(p('.cache/captures.json'), []);
  const framing = await json<Record<string, {sha256: string; focus: Focus}>>(p('manifests/framing.json'), {});
  const selected = spec.scenes.filter(s => !options.scene || s.id === options.scene);
  if (!selected.length) throw new Error('scene_not_found');
  let startFrame = 0;
  const scenes: TimelineScene[] = [];
  for (const scene of selected) {
    const narration = await cachedNarration(scene);
    if (scene.text && !narration && !options.preview) throw new Error(`narration_pending:${spec.id}/${scene.id}`);
    const visuals: Capture[] = [];
    for (const id of scene.captures) {
      const asset = captures.find(c => c.id === id && c.verified && c.result === 'passed');
      if (!asset) throw new Error(`verified_capture_pending:${id}`);
      if (!await exists(localAsset(asset.file)) || await hashFile(localAsset(asset.file)) !== asset.sha256) throw new Error(`capture_hash_mismatch:${id}`);
      const editorial = framing[id];
      if (editorial) {
        if (editorial.sha256 !== asset.sha256) throw new Error(`visual_framing_requires_review:${id}`);
        validateFocus(editorial.focus, asset.width, asset.height);
      }
      visuals.push({...asset, ...(editorial ? {focus: editorial.focus} : {})});
    }
    // All connected-role shots must come from one run and one tenant.
    if (new Set(visuals.map(v => v.scopeHash)).size > 1) throw new Error('capture_tenant_mismatch');
    const durationInFrames = sceneFrames(narration?.duration ?? 0, scene.minSeconds, fps);
    scenes.push({...scene, narration, visuals, startFrame, durationInFrames, transitionFrames: Math.round(fps * .3)});
    startFrame += durationInFrames;
  }
  const connected = scenes.flatMap(s => s.visuals).filter(c => c.flow === 'table-service');
  if (new Set(connected.map(c => c.runId)).size > 1) throw new Error('order_continuity_mismatch');
  const allScopes = scenes.flatMap(s => s.visuals.map(v => v.scopeHash));
  if (new Set(allScopes).size > 1) throw new Error('video_tenant_mismatch');
  const music = env('MEDIA_MUSIC_FILE');
  if (!music && !options.preview && ['commercial', 'social'].includes(spec.group)) throw new Error('licensed_music_pending');
  if (music) {
    const licenses = await json<{file: string; sha256: string; commercialUse: boolean; evidence: string}[]>(p('manifests/licenses.json'), []);
    if (!licenses.some(l => l.file === music && l.commercialUse && l.evidence && l.sha256)) throw new Error('music_license_missing');
    const license = licenses.find(l => l.file === music)!;
    if (license.sha256 !== await hashFile(localAsset(music))) throw new Error('music_license_asset_mismatch');
  }
  return {id: spec.id, name: spec.name, composition: spec.composition, ...size, fps, durationInFrames: startFrame, scenes, subtitles: options.subtitles !== false, preview: Boolean(options.preview), reducedMotion: false, ...(music ? {music} : {})};
}
export function timelineCues(plan: Timeline): Cue[] {
  return plan.scenes.flatMap(scene => (scene.narration?.cues ?? []).map(cue => ({text: cue.text, start: cue.start + scene.startFrame / plan.fps + .4, end: cue.end + scene.startFrame / plan.fps + .4})));
}
