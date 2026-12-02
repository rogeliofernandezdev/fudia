import test from 'node:test';
import assert from 'node:assert/strict';
import {checkVoice} from '../automation/narration/elevenlabs';
import {readFile, writeFile, unlink} from 'node:fs/promises';
import {p} from '../automation/lib';

test('voice metadata permission errors are explicit and are not retried', async () => {
  const oldKey = process.env.ELEVENLABS_API_KEY;
  const originalFetch = globalThis.fetch;
  const reportFile = p('.cache/elevenlabs-api-error.json');
  const previousReport = await readFile(reportFile).catch(() => null);
  let calls = 0;
  try {
    process.env.ELEVENLABS_API_KEY = 'test-key-for-permission-check';
    globalThis.fetch = async () => {
      calls++;
      return new Response(JSON.stringify({detail: {status: 'missing_permissions', message: 'The API key you used is missing the permission voices_read to execute this operation.'}}), {status: 401, headers: {'Content-Type': 'application/json'}});
    };
    await assert.rejects(() => checkVoice(), /elevenlabs_missing_permission:voices_read/);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.ELEVENLABS_API_KEY; else process.env.ELEVENLABS_API_KEY = oldKey;
    if (previousReport) await writeFile(reportFile, previousReport); else await unlink(reportFile).catch(() => undefined);
  }
});
