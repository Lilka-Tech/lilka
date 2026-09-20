import { expect, test } from 'bun:test';
import { canFallbackCognitiveLoop, hasPublishedCognitiveOutput } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-fallback';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

const policy = CognitivePolicySchema.parse({ version: 1, controller: 'generative', routes: { loop: { engines: [], fallbackOn: ['error', 'timeout'] } } });

test('reasoning, tool failures and delegated activity commit explicit attempts before a new engine can run', () => {
  for (const type of [
    'text-delta',
    'reasoning-delta',
    'tool-call',
    'tool-result',
    'tool-error',
    'subagent-start',
    'subagent-error',
    'advisor-start',
    'advisor-done',
  ]) {
    const published = hasPublishedCognitiveOutput('', [{ type }]);
    expect(published).toBe(true);
    expect(canFallbackCognitiveLoop(policy, new Error('failed'), published)).toBe(false);
    expect(canFallbackCognitiveLoop(null, new Error('failed'), published)).toBe(true);
  }
  expect(hasPublishedCognitiveOutput('response', [])).toBe(true);
  expect(hasPublishedCognitiveOutput('', [{ type: 'context-usage' }, { type: 'cognitive-operation' }])).toBe(false);
  expect(canFallbackCognitiveLoop(policy, Object.assign(new Error('timeout'), { code: 'cognitive_engine_timeout' }), false)).toBe(true);
  expect(canFallbackCognitiveLoop(policy, { cognitiveLoopCommitted: true }, false)).toBe(false);
});
