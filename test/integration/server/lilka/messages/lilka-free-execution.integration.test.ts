import { afterAll, beforeAll, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentContract } from '@/server/lilka/messages/domain/contracts/agent.contract';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { createTestApp, modules } from '../setup';

let app: any;
let db: DataSource;
let dataDirectory: string;
const previousDataDirectory = process.env.LILKA_DATA_DIR;
beforeAll(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'lilka-free-integration-'));
  process.env.LILKA_DATA_DIR = dataDirectory;
  ({ app } = await createTestApp([modules.messages, modules.providers]));
  db = app.get(DataSource);
}, 60_000);
afterAll(async () => {
  await app?.close();
  if (previousDataDirectory === undefined) delete process.env.LILKA_DATA_DIR;
  else process.env.LILKA_DATA_DIR = previousDataDirectory;
  if (dataDirectory) await rm(dataDirectory, { recursive: true, force: true });
});

it('boots the production message module and resolves a persisted Lilka Free agent without changing its catalog configuration', async () => {
  const free = await db.getRepository(ProviderEntity).findOneByOrFail({ name: 'custom-models' });
  const facade = await db.getRepository(ModelEntity).findOneByOrFail({ name: 'Lilka Free', provider: { id: free.id } });
  const api = await db.getRepository(ProviderEntity).save({
    name: ProviderName.GROQ,
    apiKey: 'synthetic-test-key',
    baseUrl: 'http://127.0.0.1:9',
  });
  const realModel = await db.getRepository(ModelEntity).save({ name: 'synthetic-free-model', provider: api });
  const acp = await db.getRepository(AcpProviderEntity).save({
    name: 'Synthetic Kilo',
    command: 'synthetic-do-not-run',
    registryId: 'kilo',
    lastTestStatus: 'ok',
  });
  const stored = await db.getRepository(AgentEntity).save({
    name: 'Free test agent',
    model: facade,
    executionSequence: [{ type: 'model', id: facade.id }],
    acpOptions: { model: 'paid', mode: 'plan' },
  });
  const runtime = await app.get(AgentContract).queryAgentById(stored.id);
  expect(runtime.lilkaFreeRouting).toBe(true);
  expect(runtime.resolvedExecutionSequence.map((entry: any) => entry.id)).toEqual([realModel.id, acp.id]);
  expect(runtime.acpOptions).toBeNull();
  const reread = await db.getRepository(AgentEntity).findOneByOrFail({ id: stored.id });
  expect(reread.executionSequence).toEqual([{ type: 'model', id: facade.id }]);
  expect(reread.acpOptions).toEqual({ model: 'paid', mode: 'plan' });
});

it('probes disposable ACP sessions and streams through the prewarmed standby without a cold spawn', async () => {
  const { spyOn } = await import('bun:test');
  const { AcpStreamPort } = await import('@/server/lilka/messages/domain/contracts/acp-stream.port');
  const { AcpWarmSessionService } = await import('@/server/lilka/messages/domain/services/acp-warm-session.service');
  const { FreeResourceReadinessService } = await import('@/server/lilka/messages/domain/services/free-resource-readiness.service');
  const { resolve } = await import('node:path');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const stream = app.get(AcpStreamPort);
  const open = spyOn(stream, 'openConnection');
  const cwd = await mkdtemp(`${tmpdir()}/lilka-warm-smoke-`);
  const scope = {
    projectId: crypto.randomUUID(),
    conversationId: crypto.randomUUID(),
    agentId: crypto.randomUUID(),
  } as any;
  const agent = {
    id: scope.agentId,
    name: 'Warm smoke',
    lilkaFreeRouting: true,
    systemPrompt: '',
    toolCallPermissions: [],
    resolvedExecutionSequence: ['primary', 'standby'].map((id) => ({
      type: 'acp',
      id,
      entity: {
        id,
        name: id,
        command: process.execPath,
        args: [resolve('test/fixtures/acp/acp-opencode-quota-stub.mjs')],
      },
    })),
  } as any;
  await db.getRepository(AgentEntity).save({ id: scope.agentId, name: 'Warm smoke' });
  const warm = new AcpWarmSessionService(
    stream,
    { queryAgentById: async () => agent } as never,
    { resolve: async () => ({ skills: [] }) } as never,
    { getOwnerSelection: async () => null } as never,
    { info() {}, warn() {} } as never,
    {
      assertAgentPrewarm: async () => {},
      assertAgentExecution: async () => {},
    } as never,
    undefined,
    undefined,
    app.get(FreeResourceReadinessService),
  );
  try {
    const prepared = await warm.ensure({ ...scope, workspaceCwd: cwd });
    const borrowed = await warm.acquireProvider(prepared.warmSessionId, 'standby', { ...scope, workspaceCwd: cwd });
    expect(borrowed).toBeDefined();
    const calls = open.mock.calls.length;
    let text = '';
    for await (const chunk of stream.generateStream({
      agent,
      history: [],
      userPrompt: 'Reply OK',
      workspaceCwd: cwd,
      connection: borrowed!.connection,
      keepAlive: true,
    })) {
      if (chunk.type === 'text-delta') text += chunk.text;
    }
    expect(text).toContain('ACP E2E response (opencode-go/iceman-contributor-free)');
    expect(open.mock.calls.length).toBe(calls);
    expect(calls).toBe(4);
    warm.releaseAcquire(borrowed!.warmSessionId);
    await warm.release(prepared.warmSessionId);
    expect(warm.heartbeat(borrowed!.warmSessionId)).toBe(false);
  } finally {
    warm.onModuleDestroy();
    open.mockRestore();
    await rm(cwd, { recursive: true, force: true });
  }
}, 30_000);

it('opens an explicit OpenCode ACP session without readiness probes even when its default model hits quota, allowing model switching', async () => {
  const { spyOn } = await import('bun:test');
  const { AcpStreamPort } = await import('@/server/lilka/messages/domain/contracts/acp-stream.port');
  const { AcpWarmSessionService } = await import('@/server/lilka/messages/domain/services/acp-warm-session.service');
  const { FreeResourceReadinessService } = await import('@/server/lilka/messages/domain/services/free-resource-readiness.service');
  const { resolve } = await import('node:path');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const stream = app.get(AcpStreamPort);
  const open = spyOn(stream, 'openConnection');
  const cwd = await mkdtemp(`${tmpdir()}/lilka-opencode-explicit-`);
  const scope = {
    projectId: null,
    conversationId: crypto.randomUUID(),
    agentId: crypto.randomUUID(),
  } as any;
  const providerId = crypto.randomUUID();
  const agent = {
    id: scope.agentId,
    name: 'lilkagent',
    type: 'acp',
    systemPrompt: '',
    toolCallPermissions: [],
    acpOptions: null,
    resolvedExecutionSequence: [
      {
        type: 'acp',
        id: providerId,
        entity: {
          id: providerId,
          name: 'OpenCode',
          command: process.execPath,
          args: [resolve('test/fixtures/acp/acp-opencode-quota-stub.mjs')],
        },
      },
    ],
  } as any;
  await db.getRepository(AgentEntity).save({ id: scope.agentId, name: 'lilkagent' });
  const warm = new AcpWarmSessionService(
    stream,
    { queryAgentById: async () => agent } as never,
    { resolve: async () => ({ skills: [] }) } as never,
    { getOwnerSelection: async () => null } as never,
    { info() {}, warn() {} } as never,
    {
      assertAgentPrewarm: async () => {},
      assertAgentExecution: async () => {},
    } as never,
    undefined,
    undefined,
    app.get(FreeResourceReadinessService),
  );
  try {
    const prepared = await warm.ensure({ ...scope, workspaceCwd: cwd });
    expect(prepared.ok).toBe(true);
    expect(prepared.status).toBe('ready');
    // Must not run a disposable readiness probe for non-Lilka-Free ACP agents.
    expect(open).toHaveBeenCalledTimes(1);
    const modelOption = prepared.configOptions.find((opt) => opt.id === 'model');
    expect(modelOption?.currentValue).toBe('opencode-go/deepseek-v4.1-flash');
    expect(modelOption?.options?.map((opt) => opt.value)).toContain('qwen4/qwen4-35b-a3b');

    const switched = await warm.applyConfigOption(prepared.warmSessionId, {
      optionId: 'model',
      value: 'qwen4/qwen4-35b-a3b',
      kind: 'config',
    });
    expect(switched.configOptions.find((opt) => opt.id === 'model')?.currentValue).toBe('qwen4/qwen4-35b-a3b');

    const borrowed = await warm.acquire(prepared.warmSessionId, { ...scope, workspaceCwd: cwd });
    let text = '';
    for await (const chunk of stream.generateStream({
      agent,
      history: [],
      userPrompt: 'Reply OK',
      workspaceCwd: cwd,
      connection: borrowed,
      keepAlive: true,
    })) {
      if (chunk.type === 'text-delta') text += chunk.text;
    }
    expect(text).toContain('ACP E2E response (qwen4/qwen4-35b-a3b)');
    warm.releaseAcquire(prepared.warmSessionId);
    await warm.release(prepared.warmSessionId);
  } finally {
    warm.onModuleDestroy();
    open.mockRestore();
    await rm(cwd, { recursive: true, force: true });
  }
}, 30_000);
