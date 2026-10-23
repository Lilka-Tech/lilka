import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

const project = randomUUID();
const scope = { user: randomUUID(), project, agent: randomUUID() };
const compressionProfile = { version: 1, outputContract: { id: 'context-compression', version: 1 } };
const toolProfile = {
  version: 1,
  outputContract: { id: 'context-compression', version: 1 },
  response: {
    source: { kind: 'tool.result', toolRef: 'context-compress-http', match: 'same-run-and-input-digest', ambiguity: 'reject' },
    decode: 'json',
    data: { op: 'object', fields: { summary: { op: 'path', path: '/summary' } } },
  },
};

describe('specialized agent preflight before Hook agent execution', () => {
  let db: DataSource;
  beforeAll(async () => {
    db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [LILKA_SQLITE_ENTITIES] }).initialize();
  });
  afterAll(() => db.destroy());

  async function createAgent(fields: Partial<AgentEntity>) {
    return db.getRepository(AgentEntity).save({ name: `agent-${randomUUID()}`, scopeProjectId: project, ...fields } as never) as Promise<AgentEntity>;
  }

  function run(agentId: string, config: { engineSource?: 'agent' | 'conversation' }, operationKind: 'compression' | undefined = 'compression') {
    const execute = mock(() =>
      (async function* () {
        yield { type: 'text-delta', text: 'Kept summary.' };
      })(),
    );
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      content: new HookContentStore(),
      dataSource: db,
      moduleRef: { get: () => ({ execute }) },
    }) as HookLifecycleActionExecutor;
    const id = randomUUID();
    const result = executor.execute(
      {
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
          agent: { type: 'agent', id: agentId },
          inputTemplate: 'Summarize',
          timeoutMs: 1000,
          ...config,
        },
      },
      { boundary: 'context', phase: 'before', operationId: 'op', planRevision: 0, ...(operationKind ? { operationKind } : {}) },
      scope,
      { context: { sourceText: 'Long source text to compress.' } },
    );
    return { result, execute };
  }

  it('persists and reloads ioProfile as simple-json, null for legacy agents', async () => {
    const specialized = await createAgent({ ioProfile: toolProfile as never });
    const legacy = await createAgent({});
    const repository = db.getRepository(AgentEntity);
    expect((await repository.findOneByOrFail({ id: specialized.id })).ioProfile).toEqual(toolProfile as never);
    expect((await repository.findOneByOrFail({ id: legacy.id })).ioProfile ?? null).toBeNull();
  });

  it('blocks a specialized agent without engine sequence before any child run starts', async () => {
    const agent = await createAgent({ ioProfile: compressionProfile as never, executionSequence: [] });
    const { result, execute } = run(agent.id, { engineSource: 'agent' });
    await expect(result).rejects.toThrow('ENGINE_SEQUENCE_EMPTY');
    expect(execute).not.toHaveBeenCalled();
  });

  it('runs the same agent when the hook explicitly borrows the conversation engine', async () => {
    const agent = await createAgent({ ioProfile: compressionProfile as never, executionSequence: [] });
    const { result, execute } = run(agent.id, { engineSource: 'conversation' });
    await result;
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('runs a specialized agent with an existing ACP engine and blocks it once the provider is removed', async () => {
    const provider = await db.getRepository(AcpProviderEntity).save({ name: 'provider', command: 'acp' } as never);
    const agent = await createAgent({
      ioProfile: compressionProfile as never,
      executionSequence: [{ type: 'acp', id: (provider as AcpProviderEntity).id }] as never,
    });
    const ready = run(agent.id, { engineSource: 'agent' });
    await ready.result;
    expect(ready.execute).toHaveBeenCalledTimes(1);
    await db.getRepository(AcpProviderEntity).delete({ id: (provider as AcpProviderEntity).id });
    const blocked = run(agent.id, { engineSource: 'agent' });
    await expect(blocked.result).rejects.toThrow('HOOK_ENGINE_REFERENCE_UNAVAILABLE');
    expect(blocked.execute).not.toHaveBeenCalled();
  });

  it('rejects a contract that is not the one the compression consumer applies', async () => {
    const agent = await createAgent({ ioProfile: { version: 1, outputContract: { id: 'document-summary', version: 1 } } as never });
    const { result, execute } = run(agent.id, { engineSource: 'conversation' });
    await expect(result).rejects.toThrow('CONTRACT_MISMATCH');
    expect(execute).not.toHaveBeenCalled();
  });

  it('requires the tool.result tool grant and blocks tool agents on the borrowed compression engine', async () => {
    const provider = await db.getRepository(AcpProviderEntity).save({ name: 'provider-2', command: 'acp' } as never);
    const agent = await createAgent({ ioProfile: toolProfile as never, executionSequence: [{ type: 'acp', id: (provider as AcpProviderEntity).id }] as never });
    const missing = run(agent.id, { engineSource: 'agent' });
    await expect(missing.result).rejects.toThrow('TOOL_NOT_GRANTED');

    const tool = await db.getRepository(ToolEntity).save({
      name: 'HTTP compress',
      description: 'd',
      source: 'custom',
      parametersSchema: {},
      kind: 'custom',
      projectId: project,
      ref: 'context-compress-http',
      runtimeName: 'context_compress_http',
    } as never);
    await db.getRepository(ToolCallPermissionEntity).save({ agentId: agent.id, kind: ToolCallPermissionKind.TOOL, toolId: (tool as ToolEntity).id } as never);
    const ready = run(agent.id, { engineSource: 'agent' });
    await ready.result;
    expect(ready.execute).toHaveBeenCalledTimes(1);

    const borrowed = run(agent.id, { engineSource: 'conversation' });
    await expect(borrowed.result).rejects.toThrow('ENGINE_SOURCE_TOOLS_DENIED');
    expect(borrowed.execute).not.toHaveBeenCalled();
  });

  it('keeps legacy agents (no ioProfile, no sequence) executable', async () => {
    const agent = await createAgent({ executionSequence: [] });
    const { result, execute } = run(agent.id, { engineSource: 'agent' });
    await result;
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
