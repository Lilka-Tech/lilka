import { expect, test } from 'bun:test';
import { resolveAgentExecutionEntries } from '@/server/lilka/messages/domain/services/agent-execution-sequence';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';

test('CRP-33: System 1 Only needs no generative model or provider to enter the shared local runtime', () => {
  const entries = resolveAgentExecutionEntries({ id: 'agent', decisionModelId: 'decision', executionStrategy: ExecutionStrategy.SYSTEM_1_ONLY } as never);
  // The shared decision carrier is engine metadata, not a preset-specific execution class.
  expect(entries).toMatchObject([{ type: 'model', id: 'decision', entity: { name: 'Decision runtime', supportsTools: true } }]);
  expect(entries[0].entity).not.toHaveProperty('provider');
});

test('CRP-30: configured external backends and fallback order cannot override System 1 Only', () => {
  const entries = resolveAgentExecutionEntries({
    id: 'agent',
    decisionModelId: 'decision',
    executionStrategy: ExecutionStrategy.SYSTEM_1_ONLY,
    model: { id: 'llm', name: 'external' },
    resolvedExecutionSequence: [{ type: 'acp', id: 'remote', entity: { name: 'remote' } }],
    acpCommand: 'external-agent',
    fallbackAcpProviders: [{ id: 'fallback', name: 'fallback' }],
  } as never);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ type: 'model', id: 'decision', entity: { name: 'Decision runtime' } });
  expect(entries[0].entity).not.toHaveProperty('provider');
});
