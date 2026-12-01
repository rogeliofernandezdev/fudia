import {useEffect, useState} from 'react';
import {cancelRender, continueRender, delayRender, staticFile} from 'remotion';

export function BrandFont() {
  const [handle] = useState(() => delayRender('Cargando Plus Jakarta Sans oficial'));
  useEffect(() => {
    const font = new FontFace('Plus Jakarta Sans', `url("${staticFile('brand/jakarta.woff2')}")`, {weight: '200 800', style: 'normal'});
    font.load().then(loaded => {document.fonts.add(loaded); continueRender(handle);}).catch(cancelRender);
  }, [handle]);
  return null;
}
