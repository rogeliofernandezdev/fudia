import {test} from 'node:test';
import assert from 'node:assert/strict';
import {qwenConfig, qwenHash, validateQwenCues} from '../automation/narration/qwen';
import {narrationProvider} from '../automation/narration/provider';

test('Ryan cache isolates the selected tempo and rejects unsupported voices', () => {
  const keys = ['NARRATION_PROVIDER', 'QWEN_VOICE', 'QWEN_TEMPO'];
  const original = keys.map(key => process.env[key]);
  try {
    process.env.NARRATION_PROVIDER = 'qwen';
    process.env.QWEN_VOICE = 'Ryan';
    process.env.QWEN_TEMPO = '1.08';
    assert.equal(narrationProvider(), 'qwen');
    assert.equal(qwenConfig().seed, 43);
    const first = qwenHash('¡Descubre Fudia!');
    assert.equal(qwenHash('¡Descubre Fudia!'), first);
    process.env.QWEN_TEMPO = '1';
    assert.notEqual(qwenHash('¡Descubre Fudia!'), first);
    process.env.QWEN_VOICE = 'Jamie';
    assert.throws(() => qwenConfig());
  } finally {
    keys.forEach((key, i) => {if (original[i] === undefined) delete process.env[key]; else process.env[key] = original[i];});
  }
});

test('Qwen captions reject overlaps, out-of-bounds and non-finite timing', () => {
  validateQwenCues([{text: 'Fudia', start: 0, end: 1}, {text: 'Todo conectado', start: 1.12, end: 3}], 3.1);
  assert.throws(() => validateQwenCues([{text: 'Fudia', start: 0, end: 4}], 3));
  assert.throws(() => validateQwenCues([{text: 'Fudia', start: 0, end: 2}, {text: 'Conecta', start: 1, end: 3}], 3));
  assert.throws(() => validateQwenCues([{text: 'Fudia', start: NaN, end: 1}], 3));
});
