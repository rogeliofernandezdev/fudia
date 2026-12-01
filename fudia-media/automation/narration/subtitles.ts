import type {Cue} from '../../src/config/types';
export type Alignment = {characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[]};
export function alignedCues(alignment: Alignment): Cue[] {
  if (alignment.characters.length !== alignment.character_start_times_seconds.length || alignment.characters.length !== alignment.character_end_times_seconds.length) throw new Error('alignment_length_mismatch');
  const cues: Cue[] = [];
  let text = '', start = 0, end = 0;
  for (let i = 0; i < alignment.characters.length; i++) {
    const c = alignment.characters[i]!;
    const a = alignment.character_start_times_seconds[i]!, b = alignment.character_end_times_seconds[i]!;
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < a || (i > 0 && a < alignment.character_start_times_seconds[i - 1]!)) throw new Error('alignment_invalid_time');
    if (!text) start = a;
    text += c; end = b;
    if ((text.length >= 48 || end - start >= 3.5 || /[.!?]/.test(c)) && /[\s.!?]/.test(c)) {
      if (text.trim()) cues.push({text: text.trim(), start, end}); text = '';
    }
  }
  if (text.trim()) cues.push({text: text.trim(), start, end});
  return cues;
}
function timestamp(seconds: number, separator: ',' | '.') {
  const ms = Math.round(seconds * 1000);
  return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}${separator}${String(ms % 1000).padStart(3, '0')}`;
}
export const srt = (cues: Cue[]) => cues.map((cue, i) => `${i + 1}\n${timestamp(cue.start, ',')} --> ${timestamp(cue.end, ',')}\n${cue.text}\n`).join('\n');
export const vtt = (cues: Cue[]) => 'WEBVTT\n\n' + cues.map(cue => `${timestamp(cue.start, '.')} --> ${timestamp(cue.end, '.')}\n${cue.text}\n`).join('\n');
