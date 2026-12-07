import { createHash } from 'node:crypto';

/** F19 deterministic independent expectations; never derives expected output from the reducer. */
export function makeStreamPayloads({ events = 20000, deltaCharacters = 16, think = false, seed = 'f19-stream-v1' } = {}) {
  if (!Number.isSafeInteger(events) || events < 1 || !Number.isSafeInteger(deltaCharacters) || deltaCharacters < 1) throw new Error('F19_INVALID_VOLUME');
  const base = createHash('sha256').update(seed).digest('hex');
  const delta = base.repeat(Math.ceil(deltaCharacters / base.length)).slice(0, deltaCharacters);
  const prefix = think ? '<think>private fixture reasoning</think>' : '';
  const expected = delta.repeat(events);
  return {
    version: 1,
    seed,
    events,
    delta,
    prefix,
    expected,
    expectedSha256: createHash('sha256').update(expected).digest('hex'),
    inputCharacters: prefix.length + expected.length,
  };
}
export const REASONING_GOLDENS = [
  { input: 'hello', expected: 'hello' },
  { input: '<think>secret</think>hello', expected: 'hello' },
  { input: 'before<think>secret</think>after', expected: 'beforeafter' },
  { input: 'hello<think>unfinished', expected: 'hello' },
  { input: '<think>one</think>A<think>two</think>B🙂', expected: 'AB🙂' },
];
export function makeToolOutput(bytes = 100000) {
  const block = Array.from({ length: 512 }, (_, index) => createHash('sha256').update(`f19-tool-${index}`).digest('hex')).join('');
  return JSON.stringify({ status: 'success', content: block.repeat(Math.ceil(bytes / block.length)).slice(0, bytes) });
}
