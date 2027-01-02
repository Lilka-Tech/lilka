import { expect, it } from 'bun:test';
import { applyHookModelOverride, applyModelOverride } from '@/server/lilka/messages/domain/services/agent-execution-sequence';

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

it('applyModelOverride populates a single model entry even when the agent execution sequence is empty or ACP-only', () => {
  const override = { id: 'model-override', name: 'Override' } as never;

  const fromEmpty = applyModelOverride([], override);
  expect(fromEmpty).toEqual([{ type: 'model', id: 'model-override', entity: override }] as never);

  const fromAcp = applyModelOverride([entry('acp-1', 'acp')] as never, override);
  expect(fromAcp).toEqual([{ type: 'model', id: 'model-override', entity: override }] as never);

  const fromModels = applyModelOverride([entry('model-a'), entry('model-b')] as never, override);
  expect(fromModels).toEqual([{ type: 'model', id: 'model-override', entity: override }] as never);

  const unchanged = applyModelOverride([entry('model-a')] as never, undefined);
  expect(unchanged).toEqual([entry('model-a')] as never);
});
