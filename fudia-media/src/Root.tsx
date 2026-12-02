import {Composition} from 'remotion';
import {videos} from './config/catalog';
import {Video} from './compositions/Video';
import {Captions} from './compositions/Captions';
import type {Timeline} from './config/types';

export const previewPlan: Timeline = {id: 'brand-preview', name: 'Prueba de marca', composition: 'FudiaBrandPreview', width: 1920, height: 1080, fps: 60, durationInFrames: 420, preview: true, subtitles: false, reducedMotion: false, scenes: [{id: 'brand', kind: 'intro', title: 'Tu restaurante.\nTodo conectado.', text: '', minSeconds: 7, captures: [], visuals: [], startFrame: 0, durationInFrames: 420, transitionFrames: 18}]};
export const Root = () => <>{videos.map(spec => <Composition key={spec.id} id={spec.composition} component={Video} width={1920} height={1080} fps={60} durationInFrames={420} defaultProps={{plan: {...previewPlan, id: spec.id, composition: spec.composition}}} calculateMetadata={({props}) => ({width: props.plan.width, height: props.plan.height, fps: props.plan.fps, durationInFrames: props.plan.durationInFrames})}/>)}<Composition id="FudiaCaptions" component={Captions} width={1920} height={1080} fps={60} durationInFrames={1} defaultProps={{text: 'Fudia', width: 1920, height: 1080}} calculateMetadata={({props}) => ({width: props.width, height: props.height})}/></>;
