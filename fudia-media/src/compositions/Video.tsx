import {AbsoluteFill, Img, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import type {Timeline, TimelineScene} from '../config/types';
import {AnimatedTitle, AudioNarration, BackgroundGradient, BackgroundMusic, BrandIntro, BrandOutro, DeviceScreen, FeatureCaption, SceneTransition, SplitScreen, Subtitles} from '../components/motion';
import {brand, fontFamily} from '../theme/brand';
import {BrandFont} from '../theme/Font';

function ScreenScene({scene, plan}: {scene: TimelineScene; plan: Timeline}) {
  const f = useCurrentFrame(), {width, height} = useVideoConfig();
  const vertical = height > width, square = width === height;
  const multiple = scene.kind === 'split';
  const active = scene.visuals[Math.min(scene.visuals.length - 1, Math.floor(f / scene.durationInFrames * scene.visuals.length))];
  const shots = multiple ? scene.visuals.slice(0, vertical ? 2 : 4) : active ? [active] : [];
  const mobile = shots.length === 1 && shots[0]!.width < shots[0]!.height;
  return <AbsoluteFill style={{padding: vertical ? '130px 72px 290px' : square ? '100px 65px 150px' : '150px 100px 180px', display: 'flex', flexDirection: vertical || square ? 'column' : 'row', gap: vertical ? 60 : 75, alignItems: 'center', justifyContent: 'center'}}>
    <div style={{width: vertical || square ? '100%' : '35%', flexShrink: 0, alignSelf: 'center'}}>
      <FeatureCaption>Fudia · Tu operación conectada</FeatureCaption>
      <AnimatedTitle reducedMotion={plan.reducedMotion} style={{fontSize: vertical ? 76 : square ? 61 : 66, marginTop: 28}}>{scene.title}</AnimatedTitle>
    </div>
    <div style={{width: mobile ? vertical ? 545 : square ? 290 : 330 : vertical || square ? '100%' : '62%', flexShrink: 1}}>
      {multiple ? <SplitScreen vertical={vertical}>{shots.map(shot => <div key={shot.id} style={{maxWidth: shot.width < shot.height ? vertical ? 350 : 185 : undefined, margin: 'auto'}}><DeviceScreen capture={shot} reducedMotion={plan.reducedMotion}/></div>)}</SplitScreen> : shots.map(shot => <DeviceScreen key={shot.id} capture={shot} reducedMotion={plan.reducedMotion}/>)}
    </div>
  </AbsoluteFill>;
}
export function Video({plan}: {plan: Timeline}) {
  return <AbsoluteFill style={{fontFamily, color: brand.ink}}>
    <BrandFont/>
    <BackgroundGradient/>
    {plan.scenes.map(scene => <Sequence key={scene.id} from={scene.startFrame} durationInFrames={scene.durationInFrames}>
      <SceneTransition duration={scene.durationInFrames} reducedMotion={plan.reducedMotion}>
        {scene.kind === 'intro' ? <BrandIntro title={scene.title} reducedMotion={plan.reducedMotion} vertical={plan.height > plan.width}/> : scene.kind === 'outro' ? <BrandOutro title={scene.title} reducedMotion={plan.reducedMotion} vertical={plan.height > plan.width}/> : <ScreenScene scene={scene} plan={plan}/>}
      </SceneTransition>
      {scene.narration && <Sequence from={Math.round(plan.fps * .4)}><AudioNarration src={scene.narration.file}/></Sequence>}
      {plan.subtitles && scene.narration && <Subtitles cues={scene.narration.cues}/>}
    </Sequence>)}
    {plan.music && <BackgroundMusic src={plan.music} voicedRanges={plan.scenes.filter(s => s.narration).map(s => ({start: s.startFrame / plan.fps + .4, end: s.startFrame / plan.fps + .4 + s.narration!.duration}))}/>}
    {!plan.scenes.every(s => s.kind === 'intro' || s.kind === 'outro') && <div style={{position: 'absolute', left: 70, bottom: 40, display: 'flex', alignItems: 'center', gap: 12, fontSize: 19, fontWeight: 700, color: brand.navy}}><Img src={staticFile('brand/mark.png')} style={{width: 36, height: 36, borderRadius: 8}}/>Fudia</div>}
    {plan.preview && <div style={{position: 'absolute', right: 60, bottom: 40, color: brand.secondary, fontSize: 17}}>Prueba de composición · Sin narración</div>}
  </AbsoluteFill>;
}
