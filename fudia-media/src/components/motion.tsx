import type {CSSProperties, ReactNode} from 'react';
import {AbsoluteFill, Audio, Easing, Img, OffthreadVideo, interpolate, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {brand} from '../theme/brand';
import type {Capture, Cue} from '../config/types';

const easeOut = Easing.bezier(.23, 1, .32, 1);
export function entrance(frame: number, fps: number, delay = 0) {
  return interpolate(frame - delay, [0, fps * .7], [0, 1], {easing: easeOut, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
}
export function BackgroundGradient() {
  return <AbsoluteFill style={{background: `radial-gradient(ellipse at 83% 25%, ${brand.primary}16, transparent 55%), radial-gradient(ellipse at 8% 90%, ${brand.green}0c, transparent 55%), ${brand.cloud}`}}><div style={{position: 'absolute', left: '5%', right: '5%', top: '7%', height: 1, background: brand.line}}/></AbsoluteFill>;
}
export function AnimatedTitle({children, reducedMotion = false, style}: {children: ReactNode; reducedMotion?: boolean; style?: CSSProperties}) {
  const frame = useCurrentFrame(), {fps} = useVideoConfig();
  const progress = entrance(frame, fps, fps * .1);
  return <h1 style={{margin: 0, fontSize: 76, fontWeight: 800, lineHeight: 1.09, letterSpacing: '-.045em', whiteSpace: 'pre-line', color: brand.ink, opacity: progress, transform: `translateY(${reducedMotion ? 0 : (1 - progress) * 28}px)`, ...style}}>{children}</h1>;
}
export function AnimatedSubtitle({text, style}: {text: string; style?: CSSProperties}) {
  const frame = useCurrentFrame(), {fps} = useVideoConfig();
  return <p style={{fontSize: 27, lineHeight: 1.5, color: brand.secondary, margin: 0, opacity: entrance(frame, fps, fps * .3), ...style}}>{text}</p>;
}
export function FeatureCaption({children}: {children: ReactNode}) {
  return <div style={{fontSize: 19, fontWeight: 700, color: brand.indigo, letterSpacing: '.08em', textTransform: 'uppercase'}}>{children}</div>;
}
export function CallToAction() {
  const frame = useCurrentFrame(), {fps} = useVideoConfig();
  return <div style={{display: 'inline-flex', marginTop: 46, padding: '22px 34px', borderRadius: 999, background: brand.primary, color: brand.white, fontWeight: 700, fontSize: 28, opacity: entrance(frame, fps, fps * .65)}}>Solicita una demostración <span style={{marginLeft: 24}}>↗</span></div>;
}
export function BrandIntro({title, outro = false, reducedMotion = false, vertical = false}: {title: string; outro?: boolean; reducedMotion?: boolean; vertical?: boolean}) {
  const frame = useCurrentFrame(), {fps} = useVideoConfig();
  const progress = entrance(frame, fps);
  return <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', padding: vertical ? 86 : 100, textAlign: 'center'}}>
    <div style={{width: vertical ? 340 : 300, height: vertical ? 228 : 200, marginBottom: 40, borderRadius: 36, background: brand.white, overflow: 'hidden', boxShadow: '0 20px 70px #0523520c', opacity: progress, transform: `translateY(${reducedMotion ? 0 : 20 * (1 - progress)}px) scale(${reducedMotion ? 1 : .96 + progress * .04})`}}><Img src={staticFile('brand/logo.png')} style={{width: '100%', height: '100%', objectFit: 'contain'}}/></div>
    <AnimatedTitle reducedMotion={reducedMotion} style={{fontSize: vertical ? 83 : 92, maxWidth: 1200}}>{title}</AnimatedTitle>
    {outro ? <CallToAction/> : <AnimatedSubtitle text="Fudia · Gestión de restaurantes" style={{marginTop: 35}}/>}
  </AbsoluteFill>;
}
export const BrandOutro = (props: Omit<Parameters<typeof BrandIntro>[0], 'outro'>) => <BrandIntro {...props} outro/>;

export function DesktopFrame({children, style}: {children: ReactNode; style?: CSSProperties}) {
  return <div style={{background: brand.white, padding: 10, border: `1px solid ${brand.line}`, borderRadius: 24, boxShadow: '0 28px 70px #05235217', overflow: 'hidden', ...style}}><div style={{borderRadius: 15, overflow: 'hidden', background: brand.cloud}}>{children}</div></div>;
}
export function MobileFrame({children, style}: {children: ReactNode; style?: CSSProperties}) {
  return <div style={{width: 390, padding: 10, background: brand.deepNavy, borderRadius: 42, boxShadow: '0 30px 70px #05235226', ...style}}><div style={{borderRadius: 32, overflow: 'hidden', background: brand.white}}>{children}</div></div>;
}
export function TabletFrame({children}: {children: ReactNode}) {return <DesktopFrame style={{padding: 16, borderRadius: 32}}>{children}</DesktopFrame>;}
export function AnimatedScreenshot({src, reducedMotion = false}: {src: string; reducedMotion?: boolean}) {
  const frame = useCurrentFrame(), {durationInFrames} = useVideoConfig();
  const zoom = reducedMotion ? 1 : interpolate(frame, [0, durationInFrames], [1, 1.025], {extrapolateRight: 'clamp'});
  return <Img src={staticFile(src)} style={{width: '100%', display: 'block', transform: `scale(${zoom})`, transformOrigin: '50% 45%'}}/>;
}
export function ScreenRecording({src}: {src: string}) {return <OffthreadVideo src={staticFile(src)} muted style={{width: '100%', display: 'block'}}/>;}
export function FocusedScreenshot({capture, reducedMotion = false}: {capture: Capture; reducedMotion?: boolean}) {
  const frame = useCurrentFrame(), {durationInFrames} = useVideoConfig();
  const focus = capture.focus!;
  const zoom = reducedMotion ? 1 : interpolate(frame, [0, durationInFrames], [1, 1.025], {extrapolateRight: 'clamp'});
  return <div style={{aspectRatio: `${focus.width}/${focus.height}`, overflow: 'hidden', position: 'relative', background: brand.cloud}}><div style={{position: 'absolute', inset: 0, transform: `scale(${zoom})`}}><Img src={staticFile(capture.file)} style={{position: 'absolute', maxWidth: 'none', width: `${capture.width / focus.width * 100}%`, left: `${-focus.x / focus.width * 100}%`, top: `${-focus.y / focus.height * 100}%`}}/></div></div>;
}
export function DeviceScreen({capture, reducedMotion = false}: {capture: Capture; reducedMotion?: boolean}) {
  const content = capture.recording ? <ScreenRecording src={capture.recording}/> : capture.focus ? <FocusedScreenshot capture={capture} reducedMotion={reducedMotion}/> : <AnimatedScreenshot src={capture.file} reducedMotion={reducedMotion}/>;
  if (capture.focus) return <DesktopFrame>{content}</DesktopFrame>;
  return capture.width < capture.height ? <MobileFrame style={{width: '100%'}}>{content}</MobileFrame> : <DesktopFrame>{content}</DesktopFrame>;
}
export function SplitScreen({children, vertical = false}: {children: ReactNode; vertical?: boolean}) {
  return <div style={{display: 'grid', gridTemplateColumns: vertical ? '1fr' : '1fr 1fr', gap: 24, alignItems: 'center', width: '100%'}}>{children}</div>;
}
export const DeviceComparison = SplitScreen;
export function FeatureHighlight({x, y, width, height, children}: {x: number; y: number; width: number; height: number; children?: ReactNode}) {
  return <div style={{position: 'absolute', left: x, top: y, width, height, border: `3px solid ${brand.primary}`, borderRadius: 14, boxShadow: `0 0 0 6px ${brand.primary}15`}}>{children}</div>;
}
export function Spotlight(props: Parameters<typeof FeatureHighlight>[0]) {return <FeatureHighlight {...props}/>;}
export function ZoomCamera({children, from = 1, to = 1.04, reducedMotion = false}: {children: ReactNode; from?: number; to?: number; reducedMotion?: boolean}) {
  const f = useCurrentFrame(), {durationInFrames} = useVideoConfig();
  return <div style={{transform: `scale(${reducedMotion ? 1 : interpolate(f, [0, durationInFrames], [from, to])})`}}>{children}</div>;
}
export function PanCamera({children, distance = 16, reducedMotion = false}: {children: ReactNode; distance?: number; reducedMotion?: boolean}) {
  const f = useCurrentFrame(), {durationInFrames} = useVideoConfig();
  return <div style={{transform: `translateX(${reducedMotion ? 0 : interpolate(f, [0, durationInFrames], [0, -distance])}px)`}}>{children}</div>;
}
export function AnimatedCursor({x, y}: {x: number; y: number}) {return <div style={{position: 'absolute', left: x, top: y, color: brand.ink, fontSize: 38}}>↖</div>;}
export function CursorClick({x, y}: {x: number; y: number}) {
  const f = useCurrentFrame(), {fps} = useVideoConfig(), progress = entrance(f, fps);
  return <div style={{position: 'absolute', left: x - 16, top: y - 16, width: 32, height: 32, borderRadius: '50%', border: `3px solid ${brand.primary}`, opacity: 1 - progress, transform: `scale(${.95 + progress * .6})`}}/>;
}
// Overlay only authentic notification screenshots, never fabricated app alerts.
export function NotificationAnimation({children}: {children: ReactNode}) {
  const f = useCurrentFrame(), {fps} = useVideoConfig(), progress = entrance(f, fps);
  return <div style={{opacity: progress, transform: `translateY(${(1 - progress) * 14}px)`}}>{children}</div>;
}
export function SceneTransition({children, duration, reducedMotion = false}: {children: ReactNode; duration: number; reducedMotion?: boolean}) {
  const f = useCurrentFrame(), {fps} = useVideoConfig();
  const transition = Math.max(1, Math.round(fps * .3));
  const opacity = interpolate(f, [0, transition, duration - transition, duration], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return <AbsoluteFill style={{opacity, transform: `translateY(${reducedMotion ? 0 : (1 - entrance(f, fps)) * 10}px)`}}>{children}</AbsoluteFill>;
}
export function Subtitles({cues, offset = .4}: {cues: Cue[]; offset?: number}) {
  const f = useCurrentFrame(), {fps, width, height} = useVideoConfig(), seconds = f / fps - offset;
  const current = cues.find(cue => seconds >= cue.start && seconds < cue.end);
  if (!current) return null;
  return <div style={{position: 'absolute', bottom: '7%', width: '86%', left: '7%', display: 'flex', justifyContent: 'center'}}><span style={{padding: '16px 25px', fontSize: height > width ? 44 : width === height ? 34 : 32, lineHeight: 1.4, textAlign: 'center', background: `${brand.deepNavy}f2`, color: brand.white, borderRadius: 14, maxWidth: 1100}}>{current.text}</span></div>;
}
export const AudioNarration = ({src}: {src: string}) => <Audio src={staticFile(src)}/>;
export const SoundEffect = ({src}: {src: string}) => <Audio src={staticFile(src)} volume={.14}/>;
export function BackgroundMusic({src, voicedRanges}: {src: string; voicedRanges: {start: number; end: number}[]}) {
  const {fps, durationInFrames} = useVideoConfig();
  return <Audio src={staticFile(src)} loop volume={frame => {
    const t = frame / fps;
    let volume = .18;
    for (const range of voicedRanges) if (t >= range.start - .25 && t <= range.end + .35) {
      const attack = Math.min(1, Math.max(0, (t - range.start + .25) / .25));
      const release = Math.min(1, Math.max(0, (range.end + .35 - t) / .35));
      volume = Math.min(volume, .18 - .12 * Math.min(attack, release));
    }
    return volume * Math.min(1, frame / fps, (durationInFrames - frame) / fps);
  }}/>;
}
