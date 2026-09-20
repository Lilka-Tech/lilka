import { expect, test } from 'bun:test';
import { JEV_DECISION_MODEL_ALIAS, resolveDecisionModelIdAlias } from '@/server/shared/cognitive/decision-model-id-alias';

test('resolveDecisionModelIdAlias maps @jev to seeded id', () => {
  expect(resolveDecisionModelIdAlias(JEV_DECISION_MODEL_ALIAS, '22222222-2222-4222-8222-222222222222')).toBe('22222222-2222-4222-8222-222222222222');
});

test('resolveDecisionModelIdAlias keeps explicit uuid', () => {
  expect(resolveDecisionModelIdAlias('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')).toBe(
    '11111111-1111-4111-8111-111111111111',
  );
});
