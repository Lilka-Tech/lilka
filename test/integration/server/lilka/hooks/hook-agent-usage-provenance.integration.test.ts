import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';

it('records Hook origin on the real child generation path before its model request', async () => {
  const projectId = randomUUID();
  const parentAgentId = randomUUID();
  const childAgentId = randomUUID();
  const userId = randomUUID();
  const actionId = randomUUID();
  const traceId = randomUUID();
  const boundary = {
    boundary: 'run' as const,
    phase: 'before' as const,
    operationId: 'parent-run',
    runId: 'parent-run',
    planRevision: 1,
    projectId,
    agentId: parentAgentId,
    userId,
  };
  const recorded: Array<{ executionId: string; event: Record<string, unknown> }> = [];
  const stopAfterAudit = new Error('AUDIT_RECORDED');
  const generation = Object.assign(Object.create(GenerateConversationStreamUseCase.prototype), {
    agentService: { queryAgentById: async () => ({ id: childAgentId, name: 'Child', scopeProjectId: projectId }) },
    conversationService: {
      create: async () => ({ id: randomUUID() }),
      touch: async (id: string) => ({ id, projectId, kind: ConversationKind.AGENT }),
    },
    worktrees: { listProjectWorktrees: async () => ({ workspacePath: '/tmp', repositories: [] }) },
    logger: { info() {}, warn() {}, error() {} },
    resetIdleTimers() {},
    promptDirectiveResolver: { resolve: async (prompt: string) => ({ prompt, parts: [] }) },
    localAttachmentResolver: { resolve: async () => [] },
    userSettingsService: { getOrCreateDefault: async () => ({}) },
    userPromptParser: { parse: () => [] },
    fallbackContinuation: { createEmpty: () => ({}) },
    messagesRepository: { findHistoryByConversationId: async () => [], findContextHistoryByConversationId: async () => [] },
    executionTraces: {
      ensureConversationTrace: async () => ({ id: traceId }),
      appendExecutionEvent: async (executionId: string, event: Record<string, unknown>) => {
        recorded.push({ executionId, event });
        throw stopAfterAudit;
      },
    },
  }) as GenerateConversationStreamUseCase;
  const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
    dataSource: { getRepository: () => ({ findOneBy: async () => ({ id: childAgentId, scopeProjectId: projectId }) }) },
    moduleRef: { get: () => generation },
  }) as HookLifecycleActionExecutor;

  await expect(
    executor.execute(
      {
        id: actionId,
        applicable: true,
        expression: 'always',
        failurePolicy: { kind: 'stop' },
        config: {
          id: actionId,
          kind: 'agent',
          enabled: true,
          order: 0,
          condition: null,
          agent: { type: 'agent', id: childAgentId },
          inputTemplate: 'Run child',
          timeoutMs: 1000,
        },
      },
      boundary,
      { user: userId, project: projectId, agent: parentAgentId },
      {},
    ),
  ).rejects.toThrow('AUDIT_RECORDED');
  expect(recorded).toHaveLength(1);
  expect(recorded[0]).toMatchObject({
    executionId: traceId,
    event: {
      type: 'hook.model-run.started',
      source: 'hook',
      payload: { parentRunId: 'parent-run', actionPath: [parentAgentId, childAgentId] },
    },
  });
});
