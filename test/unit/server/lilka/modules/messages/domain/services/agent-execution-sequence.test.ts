import { expect, it } from 'bun:test';
import { applyHookModelOverride } from '@/server/lilka/messages/domain/services/agent-execution-sequence';

const entry = (id: string, type: 'model' | 'acp' = 'model') => ({ type, id, entity: { id, name: id.toUpperCase() } });

it('replaces the first model entry and keeps later fallbacks and ACP engines', () => {
  const entries = [entry('model-a'), entry('model-b'), entry('acp-1', 'acp')] as never;

  const result = applyHookModelOverride(entries, { id: 'model-c', name: 'C' } as never);

  expect(result.map((item) => item.id)).toEqual(['model-c', 'model-b', 'acp-1']);
  expect(result[0].entity).toMatchObject({ id: 'model-c', name: 'C' });
});

it('does nothing when the sequence has no model engine', () => {
  const entries = [entry('acp-1', 'acp')] as never;
  expect(applyHookModelOverride(entries, { id: 'model-c' } as never)).toEqual(entries);
});

it('leaves the sequence untouched when the override is absent', () => {
  const entries = [entry('model-a')] as never;
  expect(applyHookModelOverride(entries)).toEqual(entries);
});
