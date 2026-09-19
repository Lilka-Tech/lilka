import { expect, test } from 'bun:test';
import { resolveExecutionStrategy } from '@/server/lilka/cognitive-runtime/domain/services/execution-strategy';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';

const engine = { kind: 'model', id: '00000000-0000-4000-8000-000000000001' };
test('cross-operation escalation requires an explicit nonempty distinct target (CRU-06/07)', () => {
  const policy = {
    version: 1,
    controller: 'closed',
    routes: {
      loop: { engines: [engine], escalateTo: 'generation' },
      generation: { engines: [engine] },
    },
  };
  expect(CognitivePolicySchema.parse(policy).routes.loop?.escalateTo).toBe('generation');
  expect(
    CognitivePolicySchema.safeParse({
      ...policy,
      routes: { loop: policy.routes.loop },
    }).success,
  ).toBe(false);
  expect(
    CognitivePolicySchema.safeParse({
      ...policy,
      routes: { ...policy.routes, generation: { engines: [] } },
    }).success,
  ).toBe(false);
  expect(
    CognitivePolicySchema.safeParse({
      ...policy,
      routes: { generation: { engines: [engine], escalateTo: 'generation' } },
    }).success,
  ).toBe(false);
});

test('closed controllers can reach explicitly configured coding escalation without unrelated generation routes', () => {
  const cognitivePolicy = CognitivePolicySchema.parse({
    version: 1,
    controller: 'closed',
    routes: {
      loop: { engines: [engine], escalateTo: 'coding' },
      coding: { engines: [engine] },
    },
  });
  expect(resolveExecutionStrategy({ cognitivePolicy })).toBe('system_1_first');
  expect(
    resolveExecutionStrategy({
      cognitivePolicy: CognitivePolicySchema.parse({
        version: 1,
        controller: 'closed',
        routes: {
          loop: { engines: [engine] },
          memory_write: { engines: [engine] },
        },
      }),
    }),
  ).toBe('system_1_only');
});
