import { expect, it, mock } from 'bun:test';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';

const agentId = '00000000-0000-4000-8000-000000000501';
function fixture(agent: any) {
  const start = mock(async () => ({ runId: 'qa-run' }));
  const router = Object.assign(Object.create(MessageRouter.prototype), {
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    agents: { queryAgentById: async () => agent },
    conversationGenerationRuns: { start },
    _conversations: { findConversationById: async () => ({ projectId: 'project-a' }), findConversationMetadataById: async () => ({ projectId: 'project-a' }) },
  }) as MessageRouter;
  return { router, start };
}
it('rejects an unavailable executor before allocating a generation run', async () => {
  const { router, start } = fixture({ resolvedExecutionSequence: [] });
  await expect(router.startConversationGeneration({ agentId, userPrompt: 'preserve my draft' } as any)).rejects.toThrow('No usable executor');
  expect(start).not.toHaveBeenCalled();
});
it('accepts ACP without a native model and rejects foreign project diagnostics', async () => {
  const { router, start } = fixture({
    scopeType: 'project',
    scopeProjectId: 'project-a',
    resolvedExecutionSequence: [{ id: 'acp', type: 'acp', entity: { command: 'qa-acp' } }],
  });
  expect((await router.queryExecutorReadiness({ agentId, projectId: 'project-b' })).status).toBe('unavailable');
  await router.startConversationGeneration({ agentId, projectId: 'project-a', userPrompt: 'qa' } as any);
  expect(start).toHaveBeenCalledTimes(1);
});

it('derives the project from an existing conversation and rejects a conflicting explicit project', async () => {
  const { router, start } = fixture({
    scopeType: 'project',
    scopeProjectId: 'project-a',
    resolvedExecutionSequence: [{ id: 'acp', type: 'acp', entity: { command: 'qa-acp' } }],
  });
  await router.startConversationGeneration({ agentId, conversationId: 'existing', userPrompt: 'qa' } as any);
  expect(start.mock.calls[0][0]).toMatchObject({ projectId: 'project-a' });
  await expect(router.startConversationGeneration({ agentId, conversationId: 'existing', projectId: 'project-b', userPrompt: 'qa' } as any)).rejects.toThrow(
    'conflicts',
  );
  expect(start).toHaveBeenCalledTimes(1);
});
