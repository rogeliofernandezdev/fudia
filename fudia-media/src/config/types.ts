export type Role = 'admin' | 'waiter' | 'kitchen' | 'cashier' | 'customer';
export type Format = 'horizontal' | 'vertical' | 'square';
export type Cue = {text: string; start: number; end: number};
export type Focus = {x: number; y: number; width: number; height: number};
export type Capture = {
  id: string; flow: string; scene: string; role: Role; state: string;
  file: string; recording?: string; sha256: string; recordingSha256?: string;
  capturedAt: string; duration: number; width: number; height: number;
  scopeHash: string; sourceCommit: string; flowHash: string; runId: string;
  result: 'passed'; verified: boolean; reviewer?: string;
  focus?: Focus;
};
export type Narration = {
  hash: string; sha256: string; file: string; duration: number; cues: Cue[];
  voiceId: string; modelId: string; text: string;
};
export type SceneSpec = {
  id: string; title: string; text: string; minSeconds: number;
  captures: string[]; kind?: 'intro' | 'outro' | 'screen' | 'split';
};
export type VideoSpec = {
  id: string; name: string; group: 'commercial' | 'tutorials' | 'social' | 'preview';
  composition: string; format: Format; scenes: SceneSpec[];
  targetSeconds?: number; pendingReason?: string;
};
export type TimelineScene = SceneSpec & {
  startFrame: number; durationInFrames: number; transitionFrames: number;
  narration?: Narration; visuals: Capture[];
};
export type Timeline = {
  id: string; name: string; composition: string; width: number; height: number;
  fps: number; durationInFrames: number; scenes: TimelineScene[];
  subtitles: boolean; preview: boolean; reducedMotion: boolean; music?: string;
};
