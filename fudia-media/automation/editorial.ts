import {readFile} from 'node:fs/promises';
import type {VideoSpec} from '../src/config/types';
import {p, exists, env} from './lib';
import {selectVideos} from '../src/config/catalog';

/** Editable scene scripts override the initial catalog after setup exports them. */
export async function loadEditorial(video: VideoSpec): Promise<VideoSpec> {
  if (video.group === 'preview') return video;
  if (video.group === 'social' && env('MEDIA_SERVICE_FLOW_MODE') === 'digital-auto-close') {
    if (video.targetSeconds === 60) {
      const flow = await loadEditorial(selectVideos('service-flow')[0]!);
      const outro = await loadEditorial(selectVideos('social-15-horizontal')[0]!);
      return {...video, scenes: [flow.scenes.find(s => s.id === 'flow-01-intro')!, flow.scenes.find(s => s.id === 'flow-03-menu')!, flow.scenes.find(s => s.id === 'flow-05-waiter')!, flow.scenes.find(s => s.id === 'flow-06-kitchen')!, flow.scenes.find(s => s.id === 'flow-09-checkout')!, outro.scenes.find(s => s.id === 'outro')!]};
    }
    if (video.targetSeconds === 30) video = {...video, scenes: video.scenes.map(s => s.id === 'control' ? {...s, captures: ['checkout-summary', 'checkout-confirmed']} : s)};
    if (video.targetSeconds === 15) video = {...video, scenes: video.scenes.map(s => s.id === 'operation' ? {...s, captures: ['waiter-received', 'kitchen-ready', 'checkout-confirmed']} : s)};
  }
  const folder = video.group === 'commercial' ? p('narration/commercial') : p(`narration/${video.group}`, video.id);
  const mode = env('MEDIA_SERVICE_FLOW_MODE') || 'table-service';
  if (video.id === 'service-flow' && !['table-service', 'payment-before-delivery', 'digital-auto-close'].includes(mode)) throw new Error('unsupported_recorded_flow_mode');
  const digital = video.id === 'service-flow' && mode !== 'table-service';
  const scenes = await Promise.all(video.scenes.map(async scene => {
    const alternate = `${folder}/${scene.id}.digital.txt`;
    const file = digital && await exists(alternate) ? alternate : `${folder}/${scene.id}.txt`;
    const text = await exists(file) ? (await readFile(file, 'utf8')).trim() : scene.text;
    if (!text) throw new Error('narration_script_empty');
    return {...scene, text, ...(video.id === 'service-flow' && scene.id === 'flow-05-waiter' ? {captures: ['waiter-received', 'waiter-send-action', 'waiter-sent']} : {}), ...(video.id === 'tutorial-waiter' && scene.id === 'step-2' ? {captures: ['waiter-send-action', 'waiter-sent']} : {}), ...(digital && scene.id === 'flow-08-bill' ? {title: 'El consumo,\nbajo control.', captures: ['checkout-summary']} : {}), ...(digital && mode === 'digital-auto-close' && scene.id === 'flow-07-delivery' ? {title: 'Pedido pagado.\nAtención finalizada.', captures: ['order-completed']} : {})};
  }));
  const order = ['flow-01-intro', 'flow-02-assistant', 'flow-03-menu', 'flow-04-confirm', 'flow-05-waiter', 'flow-06-kitchen', 'flow-08-bill', 'flow-09-checkout', 'flow-07-delivery', 'flow-10-outro'];
  return {...video, scenes: digital ? order.map(id => scenes.find(scene => scene.id === id)!) : scenes};
}
