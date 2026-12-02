import {copyFile, mkdir} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {setup} from '../automation/setup';
import {audit} from '../automation/audit';
import {validate} from '../automation/validation';
import {narrate} from '../automation/narration/provider';
import type {RenderRecord} from '../automation/rendering/render';
import {timeline} from '../automation/rendering/timeline';
import {mixMusic, normalize, verifyVideo} from '../automation/postprocessing/ffmpeg';
import {selectVideos} from '../src/config/catalog';
import {capturesFile} from '../automation/playwright/helpers/capture';
import {p, hashFile, json, log, save, localAsset, redact} from '../automation/lib';
import type {Capture} from '../src/config/types';
import {loadEditorial} from '../automation/editorial';

const {positionals, values} = parseArgs({allowPositionals: true, options: {
  video: {type: 'string'}, group: {type: 'string'}, scene: {type: 'string'}, flow: {type: 'string'}, resume: {type: 'string'},
  preview: {type: 'boolean'}, force: {type: 'boolean'}, generate: {type: 'boolean'}, online: {type: 'boolean'},
  'without-subtitles': {type: 'boolean'}, capture: {type: 'string'}, sha: {type: 'string'}, reviewer: {type: 'string'},
  'privacy-reviewed': {type: 'boolean'}, 'functional-reviewed': {type: 'boolean'},
}});
async function postprocess() {
  const records = await json<RenderRecord[]>(p('.cache/rendered.json'), []);
  let count = 0;
  for (const record of records.filter(r => (!values.video || r.id === values.video) && (!values.scene || r.scene === values.scene))) {
    if (record.preview) continue;
    if (await hashFile(record.file) !== record.sha256) throw new Error('render_hash_mismatch');
    record.finalFile = record.file.replace(/\.mp4$/, '-final.mp4');
    let input = record.file;
    if (record.plan.music) {
      input = record.file.replace(/\.mp4$/, '-mixed.mp4');
      await mixMusic(record.file, localAsset(record.plan.music), input);
    }
    await normalize(input, record.finalFile, record.plan.fps); count++;
  }
  await save(p('.cache/rendered.json'), records);
  return {postprocessed: count};
}
async function verify() {
  const records = (await json<RenderRecord[]>(p('.cache/rendered.json'), [])).filter(r => (!values.video || r.id === values.video) && (!values.scene || r.scene === values.scene));
  if (!records.length) throw new Error('no_rendered_videos');
  for (const record of records) {
    if (!record.preview && !record.finalFile) throw new Error('postprocessing_required');
    await verifyVideo(record.finalFile ?? record.file, {...record.plan, duration: record.plan.durationInFrames / record.plan.fps, audio: !record.preview});
  }
  return {technicallyVerified: records.length, editorialReview: 'pending'};
}
async function main() {
  const command = positionals[0];
  const selected = () => Promise.all(selectVideos(values.video, values.group).map(loadEditorial));
  switch (command) {
    case 'setup': return setup();
    case 'audit': return audit();
    case 'validate': {
      const result = await validate(values.online, await selected()); if (!result.readyForFinal) process.exitCode = 2; return result;
    }
    case 'inspect': return (await import('../automation/playwright/inspect')).inspectDeployment();
    case 'capture': return values.flow === 'table-service' ? (await import('../automation/playwright/flows/table-service')).tableService(values.resume) : (await import('../automation/playwright/flows/overviews')).captureOverviews(values.scene ?? values.flow, values.force);
    case 'approve': {
      if (!values.capture || !values.sha || !values.reviewer || !values['privacy-reviewed'] || !values['functional-reviewed']) throw new Error('explicit_privacy_and_functional_review_required');
      const records = await json<Capture[]>(capturesFile, []);
      const record = records.find(r => r.id === values.capture);
      if (!record || record.sha256 !== values.sha) throw new Error('review_capture_hash_mismatch');
      const source = p('.cache/quarantine', record.file);
      if (await hashFile(source) !== record.sha256) throw new Error('review_file_changed');
      await mkdir(p('assets/screenshots'), {recursive: true});
      await copyFile(source, localAsset(record.file));
      record.verified = true; record.reviewer = values.reviewer;
      await save(capturesFile, records);
      return {approved: record.id};
    }
    case 'narrate': return narrate(await selected(), values.scene, values.generate);
    case 'plan': {
      for (const video of await selected()) {
        const plan = await timeline(video, {preview: values.preview, scene: values.scene, subtitles: !values['without-subtitles']});
        await save(p('manifests/generated', `${video.id}-timeline.json`), plan);
      }
      return {planned: (await selected()).length};
    }
    case 'render': {
      const {render} = await import('../automation/rendering/render');
      for (const video of await selected()) await render(video, {scene: values.scene, preview: values.preview, subtitles: !values['without-subtitles'], force: values.force});
      return {rendered: (await selected()).length};
    }
    case 'postprocess': return postprocess();
    case 'verify': return verify();
    case 'bundle': return {bundle: await (await import('../automation/rendering/render')).bundleProject()};
    case 'pipeline': {
      await setup(); await audit();
      const status = await validate(true, await selected());
      if (!status.readyForFinal) {process.exitCode = 2; return status;}
      // Full builds consume no paid API credits unless --generate is explicit.
      await narrate(await selected(), values.scene, values.generate);
      const {render} = await import('../automation/rendering/render');
      for (const video of await selected()) {
        await render(video, {scene: values.scene, subtitles: true});
        await render(video, {scene: values.scene, subtitles: false});
      }
      await postprocess(); return verify();
    }
    default: throw new Error('unknown_media_command');
  }
}
main().then(result => {if (result) log('command_completed', {command: positionals[0], result});}).catch(async error => {
  // Browser/HTTP exceptions can contain private URLs or form values. Expose only safe codes.
  const message = error instanceof Error ? error.message : '';
  const safeCode = /^[a-z][a-z0-9_:/,.-]{0,240}$/.test(message) ? message : 'operation_failed_see_configuration_and_private_evidence';
  await save(p('.cache/last-error.json'), {command: positionals[0], message: redact(message), detail: error instanceof Error ? error.cause : undefined});
  log('command_failed', {command: positionals[0], code: safeCode}); process.exitCode = 1;
});
