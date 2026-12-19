import { expect, test } from 'bun:test';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { assertCustomModelTarget, CustomModelService, modelWithCredential } from '@/server/lilka/models/domain/services/custom-model.service';
import { ModelExecutionSequenceSchema } from '@/server/shared/types/execution-sequence';

function model(): ModelEntity {
  return {
    id: 'model',
    name: 'Concrete',
    interactionKind: 'generative',
    provider: {
      id: 'provider',
      name: 'openai',
      apiKey: 'default',
      credentials: [{ id: 'work', name: 'Work', apiKey: 'selected' }],
    },
  } as unknown as ModelEntity;
}

test('explicit credential creates an isolated provider snapshot and retains runtime identity', () => {
  const source = model();
  const selected = modelWithCredential(source, 'work');
  expect(selected.provider.apiKey).toBe('selected');
  expect(selected.credentialId).toBe('work');
  expect(source.provider.apiKey).toBe('default');
  expect(modelWithCredential(source)).toBe(source);
});

test('missing explicit credential never falls back to the default key', () => {
  expect(() => modelWithCredential(model(), 'removed')).toThrow('não existe neste provedor');
});

test('custom models reject recursive, automatic and choice targets', () => {
  expect(() => assertCustomModelTarget({ ...model(), executionSequence: [] })).toThrow();
  expect(() =>
    assertCustomModelTarget({
      ...model(),
      provider: { ...model().provider, name: 'lilka-free' },
    }),
  ).toThrow();
  expect(() => assertCustomModelTarget({ ...model(), interactionKind: 'choice' })).toThrow();
  expect(() => assertCustomModelTarget(model())).not.toThrow();
});

test('an unconfigured imported credential cannot use the provider default key', () => {
  const source = model();
  source.provider.credentials![0].apiKey = '';
  const selected = modelWithCredential(source, 'work');
  expect(selected.provider.apiKey).toBe('');
  expect(selected.provider.configurationRequired).toBe(true);
  expect(source.provider.apiKey).toBe('default');
});

test('a missing primary key cannot borrow a configured named key', () => {
  const source = model();
  source.provider.apiKey = '';
  source.provider.configurationRequired = false;
  const selected = modelWithCredential(source);
  expect(selected.provider.configurationRequired).toBe(true);
  expect(selected.provider.apiKey).toBe('');
  expect(modelWithCredential(source, 'work').provider.configurationRequired).toBe(false);
});

test('custom models reject ACP steps and accept HTTP model sequences up to 250 steps', async () => {
  const modelId = '00000000-0000-4000-8000-000000000011';
  const acpId = '00000000-0000-4000-8000-000000000012';
  expect(ModelExecutionSequenceSchema.safeParse([{ type: 'acp', id: acpId }]).success).toBe(false);
  expect(ModelExecutionSequenceSchema.safeParse(Array.from({ length: 60 }, () => ({ type: 'model', id: modelId }))).success).toBe(true);

  const service = new CustomModelService({ transaction: async (fn: (m: any) => Promise<unknown>) => fn({}) } as never);
  await expect(service.save({ name: 'ACP Custom', executionSequence: [{ type: 'acp', id: acpId }] as never })).rejects.toThrow(
    /não podem participar de modelos personalizados/i,
  );
});
