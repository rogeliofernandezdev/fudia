import {AbsoluteFill} from 'remotion';
import {BrandFont} from '../theme/Font';
import {fontFamily} from '../theme/brand';
import {Subtitles} from '../components/motion';

export function Captions({text}: {text: string; width: number; height: number}) {
  return <AbsoluteFill style={{fontFamily, backgroundColor: 'transparent'}}><BrandFont/><Subtitles cues={[{text, start: 0, end: 1000}]} offset={0}/></AbsoluteFill>;
}
