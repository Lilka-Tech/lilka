import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { PrepareConversationContextUseCase } from '@/server/lilka/messages/domain/use-cases/prepare-conversation-context.use-case';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/shared/constants/context-compressor.constants';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { decodeCompressionHookPayload } from '@/server/shared/specialized-agents/context-compression.contract';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

const compressionHistory = () =>
  ['old-user', 'old-assistant', 'latest-user', 'latest-assistant'].map((id) => ({
    id,
    role: id.includes('assistant') ? 'assistant' : 'user',
    content: id === 'old-user' ? 'verified request' : id,
    ...(id === 'old-assistant' ? { output: 'pwd /workspace' } : {}),
  }));

/**
 * P07-T09 — vertical slice: hook child → executor payload → consumer validation → checkpoint (no second model call).
 */
describe('specialized agents M1 vertical (compression)', () => {
  let db: DataSource;
  const projectId = randomUUID();
  const userId = randomUUID();
  const hostAgentId = randomUUID();

  beforeAll(async () => {
    db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [LILKA_SQLITE_ENTITIES] }).initialize();
  });
  afterAll(() => db.destroy());

  async function createLegacyCompressor(name = 'legacy-compressor') {
    return db.getRepository(AgentEntity).save({ name, scopeProjectId: projectId } as never) as Promise<AgentEntity>;
  }

  function mockStream(text: string) {
    return mock(() =>
      (async function* () {
        yield { type: 'text-delta', text };
      })(),
    );
  }

  function buildExecutor(content: HookContentStore, streamText: string, compressorId: string) {
    const execute = mockStream(streamText);
    return {
      executor: Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
        content,
        dataSource: db,
        moduleRef: { get: () => ({ execute }) },
        memories: { buildContext: async () => ({}) },
      }) as HookLifecycleActionExecutor,
      execute,
    };
  }

  function compressionRuntimeAction(compressorId: string) {
    const id = randomUUID();
    return {
      id,
      applicable: true,
      expression: 'always',
      failurePolicy: { kind: 'stop' },
      config: {
        id,
        kind: 'agent',
        enabled: true,
        order: 0,
        condition: null,
        agent: { type: 'agent', id: compressorId },
        inputTemplate: 'Summarize',
        timeoutMs: 1000,
        engineSource: 'conversation',
        memoryScope: 'none',
      },
    };
  }

  async function installCompressionAgentHook(compressorId: string) {
    const actionId = randomUUID();
    await new HookConfigurationRepository(db).createDefinition(
      {
        ownerType: 'agent',
        ownerId: hostAgentId,
        event: 'context_compression_before',
        resolution: 'compose',
        enabled: true,
        order: 0,
        revision: 1,
        condition: { op: 'eq', path: 'operation.kind', value: 'compression' },
      },
      [
        {
          id: actionId,
          kind: 'agent',
          enabled: true,
          order: 0,
          condition: null,
          revision: 1,
          config: {
            ...compressionRuntimeAction(compressorId).config,
            id: actionId,
          },
          failurePolicy: { kind: 'stop' },
        },
      ],
    );
  }

  function buildPrepareUseCase(
    content: HookContentStore,
    sink: ScopedLifecycleSink,
    compact: ReturnType<typeof mock>,
    previousCheckpoint = { id: 'checkpoint-prev', summary: 'keep previous', sourceReferences: [] },
  ) {
    return new PrepareConversationContextUseCase(
      { estimateMessagesTokens: () => 100, boundWithExclusions: () => ({ history: [], excluded: compressionHistory().slice(0, 2) }) } as never,
      {
        findHistoryByConversationId: async () => compressionHistory(),
        markMessagesExcludedFromContext: async () => undefined,
      } as never,
      { findActiveBounded: async () => previousCheckpoint, findActiveIdentity: async () => previousCheckpoint } as never,
      { compact } as never,
      {
        getModelInstanceAsync: async () => {
          throw new Error('must not call model twice');
        },
      } as never,
      createPinoLoggerMock() as never,
      sink,
      content,
    );
  }

  it('HookLifecycleActionExecutor materializes legacy assistant text into a valid compression payload (A01)', async () => {
    const compressor = await createLegacyCompressor();
    const content = new HookContentStore();
    const { executor } = buildExecutor(content, 'Kept summary from legacy text.', compressor.id);
    const action = compressionRuntimeAction(compressor.id);
    const scope = { user: userId, project: projectId, agent: hostAgentId };
    const event = {
      boundary: 'context' as const,
      phase: 'before' as const,
      operationId: 'op',
      planRevision: 0,
      operationKind: 'compression' as const,
      runId: randomUUID(),
    };
    const result = await executor.execute(action, event, scope, { context: { sourceText: 'Long source text to compress.' } });
    const effect = result.effects?.[0];
    expect(effect).toMatchObject({ type: 'context.replace', target: 'messages' });
    expect(decodeCompressionHookPayload(content.take((effect as { contentRef: string }).contentRef))?.summary).toBe('Kept summary from legacy text.');
  });

  it('HookLifecycleActionExecutor accepts a child compression-result envelope from specialized output', async () => {
    const compressor = await createLegacyCompressor('structured-compressor');
    const content = new HookContentStore();
    const envelope = JSON.stringify({ kind: 'compression-result', summary: 'Envelope handoff summary' });
    const { executor } = buildExecutor(content, envelope, compressor.id);
    const result = await executor.execute(
      compressionRuntimeAction(compressor.id),
      { boundary: 'context', phase: 'before', operationId: 'op', planRevision: 0, operationKind: 'compression', runId: randomUUID() },
      { user: userId, project: projectId, agent: hostAgentId },
      { context: { sourceText: 'body' } },
    );
    const ref = (result.effects?.[0] as { contentRef: string }).contentRef;
    expect(decodeCompressionHookPayload(content.take(ref))?.summary).toBe('Envelope handoff summary');
  });

  it('PrepareConversationContextUseCase applies a hook summary without a second model call', async () => {
    const compressor = await createLegacyCompressor('vertical-compressor');
    await installCompressionAgentHook(compressor.id);
    const content = new HookContentStore();
    const { executor, execute } = buildExecutor(content, 'Delegated handoff summary', compressor.id);
    const sink = new ScopedLifecycleSink(
      db,
      async () => userId,
      (action, boundary, owners, state) => executor.execute(action, boundary, owners, state),
    );
    const compact = mock(async (input: { compressionSummary?: string }) => ({ id: 'checkpoint-new', summary: input.compressionSummary }));
    const service = buildPrepareUseCase(content, sink, compact);
    const conversationId = randomUUID();
    const result = await service.compactNow({
      conversationId,
      projectId,
      agentId: hostAgentId,
      userId,
      backend: 'model',
      model: { id: randomUUID(), name: 'm', contextWindow: 128_000 } as never,
      focusInstruction: 'keep evidence',
    });
    expect(result?.summary).toBe('Delegated handoff summary');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(compact).toHaveBeenCalledTimes(1);
    expect(compact.mock.calls[0]?.[0].compressionSummary).toBe('Delegated handoff summary');
  });

  it('PrepareConversationContextUseCase preserves the previous checkpoint when consumer validation rejects the hook payload', async () => {
    const compressor = await createLegacyCompressor('ratio-compressor');
    await installCompressionAgentHook(compressor.id);
    const content = new HookContentStore();
    const { executor } = buildExecutor(content, 'x'.repeat(200), compressor.id);
    const sink = new ScopedLifecycleSink(
      db,
      async () => userId,
      (action, boundary, owners, state) => executor.execute(action, boundary, owners, state),
    );
    const compact = mock(async () => ({ id: 'checkpoint-new', summary: 'must not apply' }));
    const service = buildPrepareUseCase(content, sink, compact);
    const result = await service.compactNow({
      conversationId: randomUUID(),
      projectId,
      agentId: hostAgentId,
      backend: 'model',
      model: { id: randomUUID(), name: 'm', contextWindow: 128_000 } as never,
    });
    expect(result).toMatchObject({ id: 'checkpoint-prev', summary: 'keep previous' });
    expect(compact).not.toHaveBeenCalled();
  });

  it('seeds compression hooks with engineSource conversation via project hook defaults', async () => {
    const lilkagentId = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'M1 gate project' });
    await db.getRepository(AgentEntity).save({ id: lilkagentId, name: LILKAGENT_NAME, scopeProjectId: projectId } as never);
    await new ProjectHookDefaultsService(db).ensureForLilkagent(lilkagentId, projectId);
    const hooks = await new HookConfigurationRepository(db).listForOwner('agent', lilkagentId);
    for (const event of ['context_compression_before', 'context_limit_reached'] as const) {
      const hook = hooks.find((row) => row.event === event)!;
      expect(hook.actions[0]?.config).toMatchObject({
        kind: 'agent',
        engineSource: 'conversation',
        agent: { type: 'agent', id: CONTEXT_COMPRESSOR_AGENT_ID },
      });
    }
  });
});
