import { expect, test } from 'bun:test';
import { resolveAgentExecutionEntries } from '@/server/lilka/messages/domain/services/agent-execution-sequence';

test('HAR-27: a local Engine runs through the same ordered Engine configuration', () => {
  const local = { type: 'model', id: 'local', entity: { id: 'local', name: 'Local', supportsTools: true } };
  const entries = resolveAgentExecutionEntries({ id: 'agent', resolvedExecutionSequence: [local] } as never);
  expect(entries).toEqual([local]);
});

test('HAR-53: a configured fallback remains ordered after an unsupported primary Engine', () => {
  const primary = { type: 'model', id: 'primary', entity: { id: 'primary', name: 'Primary', supportsTools: false } };
  const fallback = { type: 'acp', id: 'fallback', entity: { id: 'fallback', name: 'Fallback', supportsTools: true } };
  const entries = resolveAgentExecutionEntries({
    id: 'agent',
    resolvedExecutionSequence: [primary, fallback],
  } as never);
  expect(entries).toEqual([primary, fallback]);
});
