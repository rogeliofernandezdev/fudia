import {copyFile} from 'node:fs/promises';
import {json, p, localAsset, hashFile, save, log} from '../automation/lib';
import type {RenderRecord} from '../automation/rendering/render';
import {mixMusic, normalize, verifyVideo} from '../automation/postprocessing/ffmpeg';

const records = await json<RenderRecord[]>(p('.cache/rendered.json'));
const record = records.find(r => r.id === 'service-flow' && !r.scene && !r.preview && r.subtitles);
if (!record || await hashFile(record.file) !== record.sha256) throw new Error('corrected_render_record_required');
const finalFile = p('output/commercial/fudia-commercial-ryan-corrected.mp4');
let input = record.file;
if (record.plan.music) {
  input = p('output/commercial/service-flow-corrected-mixed.mp4');
  await mixMusic(record.file, localAsset(record.plan.music), input);
}
log('corrected_music_mixed');
await normalize(input, finalFile, record.plan.fps);
await verifyVideo(finalFile, {...record.plan, duration: record.plan.durationInFrames / record.plan.fps, audio: true});
record.finalFile = finalFile;
await save(p('.cache/rendered.json'), records);
for (const extension of ['srt', 'vtt']) await copyFile(p(`assets/subtitles/service-flow-subtitled.${extension}`), p(`output/commercial/fudia-commercial-ryan-corrected.${extension}`));
await save(p('manifests/generated/service-flow-delivery.json'), {
  status: 'encoded_content_review_pending', file: finalFile, sha256: await hashFile(finalFile),
  previousVersion: 'rejected_repeated_intro', renderer: 'resolved-local-composition-v2',
  duration: record.plan.durationInFrames / record.plan.fps, technicalChecksPassed: true,
  technicalChecksDoNotCertifyVisualContent: true,
});
log('corrected_commercial_ready_for_content_audit', {file: finalFile});
