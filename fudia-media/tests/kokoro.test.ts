import test from 'node:test';
import assert from 'node:assert/strict';
import {kokoroConfig, kokoroHash} from '../automation/narration/kokoro';
import {narrationProvider} from '../automation/narration/provider';

test('local narration cache changes with voice and speed and needs no API key', () => {
  const previous = {provider: process.env.NARRATION_PROVIDER, voice: process.env.KOKORO_VOICE, speed: process.env.KOKORO_SPEED, apiKey: process.env.ELEVENLABS_API_KEY};
  try {
    delete process.env.ELEVENLABS_API_KEY;
    process.env.NARRATION_PROVIDER = 'kokoro';
    process.env.KOKORO_VOICE = 'em_alex';
    process.env.KOKORO_SPEED = '.96';
    assert.equal(narrationProvider(), 'kokoro');
    assert.equal(kokoroConfig().voiceId, 'em_alex');
    const first = kokoroHash('Fudia conecta tu restaurante.');
    assert.equal(first, kokoroHash('Fudia conecta tu restaurante.'));
    process.env.KOKORO_VOICE = 'ef_dora';
    assert.notEqual(first, kokoroHash('Fudia conecta tu restaurante.'));
    process.env.KOKORO_VOICE = 'em_alex';
    process.env.KOKORO_SPEED = '1.1';
    assert.notEqual(first, kokoroHash('Fudia conecta tu restaurante.'));
    process.env.KOKORO_VOICE = 'af_heart';
    assert.throws(() => kokoroConfig());
    process.env.NARRATION_PROVIDER = 'unknown';
    assert.throws(() => narrationProvider());
  } finally {
    for (const [key, value] of Object.entries({NARRATION_PROVIDER: previous.provider, KOKORO_VOICE: previous.voice, KOKORO_SPEED: previous.speed, ELEVENLABS_API_KEY: previous.apiKey})) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
