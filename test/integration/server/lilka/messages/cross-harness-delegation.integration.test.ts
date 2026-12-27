import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { AcpGenerateStreamParams, AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import type { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import type { UserSettingsContract } from '@/server/lilka/messages/domain/contracts/user-settings.contract';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';
import { CrossHarnessDelegationService } from '@/server/lilka/messages/domain/services/cross-harness-delegation.service';
import { ExecutionTargetResolverService, type ResolvedExecutionTarget } from '@/server/lilka/messages/domain/services/execution-target-resolver.service';
import { PromptDirectiveResolverService } from '@/server/lilka/messages/domain/services/prompt-directive-resolver.service';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { ExecutionTargetRef } from '@/server/shared/types/execution-target.type';
import type { UUID } from '@/server/shared/types/uuid';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const CURSOR_ACP_ID = '11111111-1111-4111-8111-111111111111' as UUID;
const GEMINI_ACP_ID = '22222222-2222-4222-8222-222222222222' as UUID;
const GEMINI_AGENT_ID = '33333333-3333-4333-8333-333333333333' as UUID;
const MODEL_ID = '44444444-4444-4444-8444-444444444444' as UUID;
const OAUTH_CRED_ID = '55555555-5555-4555-8555-555555555555' as UUID;

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function createFakeLogger() {
  return {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  } as never;
}

function makeAcpProvider(id: UUID, name: string, registryId: string): AcpProviderEntity {
  return {
    id,
    name,
    command: `${registryId}-acp`,
    args: ['--stdio'],
    envData: null,
    registryId,
    description: null,
    iconUrl: null,
    version: '1.0.0',
    profileMode: 'isolated',
    managedHomeDir: null,
    sharedHomeDir: null,
    continuationKey: null,
    authLabel: null,
    discoveredModels: null,
    discoveredConfigOptions: null,
    modelsDiscoveredAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as AcpProviderEntity;
}

function makeAgent(id: UUID, name: string, type: AgentType, acpProvider?: AcpProviderEntity): AgentEntity {
  return {
    id,
    name,
    type,
    acpProvider: acpProvider ?? null,
    managedAcpProviderId: acpProvider?.id ?? null,
    systemPrompt: 'Base prompt',
    fallbackModels: [],
  } as unknown as AgentEntity;
}

describe('Cross-harness & self-delegation integration', () => {
  it('resolves @agent:cursor:gpt-astra-6.3, @agent:gemini, @line/@chat/@task alongside real @file mentions without ENOENT', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'lilka-mention-'));
    tempDirs.push(workspace);
    writeFileSync(join(workspace, 'notes.md'), 'hello workspace\n', 'utf8');

    const targetResolverStub = {
      listAvailableTargets: async () => [
        {
          id: `acp:${CURSOR_ACP_ID}:gpt-astra-6.3`,
          kind: 'harness-model' as const,
          displayLabel: 'Cursor:gpt-astra-6.3',
          harnessLabel: 'Cursor',
          modelLabel: 'gpt-astra-6.3',
          mentionToken: '@agent:cursor:gpt-astra-6.3',
          ref: {
            kind: 'acp',
            acpProviderId: CURSOR_ACP_ID,
            modelSlug: 'gpt-astra-6.3',
          } satisfies ExecutionTargetRef,
        },
        {
          id: `agent:${GEMINI_AGENT_ID}`,
          kind: 'agent' as const,
          displayLabel: 'Gemini CLI · ACP',
          harnessLabel: 'Gemini CLI',
          modelLabel: 'ACP',
          mentionToken: '@agent:gemini',
          ref: {
            kind: 'agent',
            agentId: GEMINI_AGENT_ID,
          } satisfies ExecutionTargetRef,
        },
      ],
    } as unknown as ExecutionTargetResolverService;

    const fileContentStub = {
      stat: async () => ({ size: 16, isFile: true }),
      readText: async () => 'hello workspace\n',
    };

    const resolver = new PromptDirectiveResolverService(
      createFakeLogger(),
      { findOne: async () => null } as never,
      { findByProject: async () => [], findGlobal: async () => [] } as never,
      fileContentStub as never,
      targetResolverStub,
    );

    const projectId = '66666666-6666-4666-8666-666666666666' as UUID;
    const resolved = await resolver.resolve(
      'Peça ao @agent:cursor:gpt-astra-6.3 e ao @gemini para revisar @file:notes.md com @line:line-123 @chat:chat-456 @task:task-789',
      projectId,
    );

    expect(resolved.mentionedTargets).toHaveLength(2);
    expect(resolved.mentionedTargets?.[0]?.mentionToken).toBe('@agent:cursor:gpt-astra-6.3');
    expect(resolved.mentionedTargets?.[0]?.ref).toEqual({
      kind: 'acp',
      acpProviderId: CURSOR_ACP_ID,
      modelSlug: 'gpt-astra-6.3',
    });
    expect(resolved.mentionedTargets?.[1]?.mentionToken).toBe('@agent:gemini');
    expect(resolved.mentionedEntities).toEqual([
      { kind: 'line', token: '@line:line-123', reference: 'line-123' },
      { kind: 'chat', token: '@chat:chat-456', reference: 'chat-456' },
      { kind: 'task', token: '@task:task-789', reference: 'task-789' },
    ]);
    expect(resolved.fileMentions).toEqual(['notes.md']);
  });

  it('lists and resolves @agent:model uniformly from fallback/custom models for Lilka agents and discovered models for ACP agents', async () => {
    const dbDir = mkdtempSync(join(tmpdir(), 'lilka-targets-db-'));
    tempDirs.push(dbDir);
    const dataSource = createLilkaSqliteDataSource({
      database: join(dbDir, 'lilka.sqlite'),
    });
    await dataSource.initialize();
    try {
      const providerRepo = dataSource.getRepository(ProviderEntity);
      const modelRepo = dataSource.getRepository(ModelEntity);
      const acpRepo = dataSource.getRepository(AcpProviderEntity);
      const agentRepo = dataSource.getRepository(AgentEntity);

      const openaiProvider = await providerRepo.save(
        providerRepo.create({
          name: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-test',
          configurationRequired: false,
        }),
      );
      const customProvider = await providerRepo.save(
        providerRepo.create({
          name: 'custom-models',
          baseUrl: 'local://custom-models',
          apiKey: '',
          configurationRequired: false,
        }),
      );
      const gpt5 = await modelRepo.save(modelRepo.create({ name: 'gpt-5', provider: openaiProvider }));
      const sonnet = await modelRepo.save(modelRepo.create({ name: 'claude-sonnet-4', provider: openaiProvider }));
      const fallbackChain = await modelRepo.save(
        modelRepo.create({
          name: 'Dev Fallback Chain',
          provider: customProvider,
          executionSequence: [
            { type: 'model', id: gpt5.id },
            { type: 'model', id: sonnet.id },
          ],
        }),
      );

      const devAgent = await agentRepo.save(
        agentRepo.create({
          name: 'Dev',
          type: AgentType.INTERNAL,
          model: fallbackChain,
          executionSequence: [{ type: 'model', id: fallbackChain.id }],
          fallbackModelIds: [],
        }),
      );

      const cursorAcp = await acpRepo.save(
        acpRepo.create({
          name: 'Cursor',
          command: 'cursor-agent',
          args: ['acp'],
          registryId: 'cursor',
          discoveredModels: [{ slug: 'gpt-astra-6.3', name: 'GPT Astra 6.3', optionId: 'model' }],
        }),
      );
      await agentRepo.save(
        agentRepo.create({
          name: 'Cursor',
          type: AgentType.ACP_DIRECT,
          acpProvider: cursorAcp,
          managedAcpProviderId: cursorAcp.id,
          executionSequence: [{ type: 'acp', id: cursorAcp.id }],
          fallbackModelIds: [],
        }),
      );

      const resolver = new ExecutionTargetResolverService(dataSource);
      const targets = await resolver.listAvailableTargets();
      const tokens = targets.map((t) => t.mentionToken);

      expect(tokens).toContain('@agent:dev');
      expect(tokens).toContain('@agent:dev:gpt-5');
      expect(tokens).toContain('@agent:dev:claude-sonnet-4');
      expect(tokens).toContain('@agent:cursor');
      expect(tokens).toContain('@agent:cursor:gpt-astra-6.3');

      const resolvedFallback = await resolver.resolve({
        kind: 'agent',
        agentId: devAgent.id,
        modelSlug: 'claude-sonnet-4',
      });
      expect(resolvedFallback.targetAgent?.id).toBe(devAgent.id);
      expect(resolvedFallback.entries[0]?.type).toBe('model');
      expect(resolvedFallback.entries[0]?.id).toBe(sonnet.id);
      expect(resolvedFallback.displayLabel).toBe('Dev:claude-sonnet-4');

      await expect(
        resolver.resolve({
          kind: 'agent',
          agentId: devAgent.id,
          modelSlug: 'not-configured',
        }),
      ).rejects.toThrow(/não está configurado no agente/);
    } finally {
      if (dataSource.isInitialized) await dataSource.destroy();
    }
  });

  it('delegates to ACP harness with model override, supports safe self-delegation, and blocks nested self-loop & depth overflow', async () => {
    const cursorAcp = makeAcpProvider(CURSOR_ACP_ID, 'Cursor', 'cursor');
    const geminiAcp = makeAcpProvider(GEMINI_ACP_ID, 'Gemini CLI', 'gemini-cli');
    const geminiAgent = makeAgent(GEMINI_AGENT_ID, 'Gemini CLI', AgentType.ACP_DIRECT, geminiAcp);

    const capturedAcpCalls: AcpGenerateStreamParams[] = [];
    const acpStreamStub = {
      async *generateStream(params: AcpGenerateStreamParams) {
        capturedAcpCalls.push(params);
        yield {
          type: 'tool-result' as const,
          toolCallId: 'tc-1',
          toolName: 'file_edit',
          output: 'ok',
        };
        yield {
          type: 'text-delta' as const,
          text: `Executed by ${params.agent.acpProvider?.name} (${params.configOverrides?.model ?? 'default'})`,
        };
        return { text: '' };
      },
    } as unknown as AcpStreamPort;

    const capturedModelCalls: Array<{
      model: ModelEntity;
      disableSelfDelegation?: boolean;
    }> = [];
    const aiContractStub = {
      async *generateStream(params: { model: ModelEntity; subagentExecutionContext?: { disableSelfDelegation?: boolean } }) {
        capturedModelCalls.push({
          model: params.model,
          disableSelfDelegation: params.subagentExecutionContext?.disableSelfDelegation,
        });
        yield {
          type: 'text-delta' as const,
          text: `Model ${params.model.name} via cred ${params.model.credentialId ?? 'default'}`,
        };
        return { text: '' };
      },
    } as unknown as AiContract;

    const targetResolverStub = {
      async resolve(target: ExecutionTargetRef): Promise<ResolvedExecutionTarget> {
        if (target.kind === 'acp' && target.acpProviderId === CURSOR_ACP_ID) {
          return {
            entries: [{ type: 'acp', id: cursorAcp.id, entity: cursorAcp }],
            descriptor: {
              kind: 'acp',
              acpProviderId: cursorAcp.id,
              modelSlug: target.modelSlug ?? null,
            },
            acpOptionsPatch: target.modelSlug ? { model: target.modelSlug } : undefined,
            displayLabel: `Cursor · ${target.modelSlug ?? 'default'}`,
            harnessLabel: 'Cursor',
            modelLabel: target.modelSlug ?? 'default',
          };
        }
        if (target.kind === 'agent' && target.agentId === GEMINI_AGENT_ID) {
          return {
            entries: [{ type: 'acp', id: geminiAcp.id, entity: geminiAcp }],
            descriptor: {
              kind: 'acp',
              acpProviderId: geminiAcp.id,
              modelSlug: target.modelSlug ?? null,
            },
            targetAgent: geminiAgent,
            displayLabel: 'Gemini CLI',
            harnessLabel: 'Gemini CLI',
            modelLabel: target.modelSlug ?? 'default',
          };
        }
        if (target.kind === 'model' && target.modelId === MODEL_ID) {
          const model = {
            id: MODEL_ID,
            name: 'gpt-5',
            credentialId: target.credentialId ?? null,
          } as unknown as ModelEntity;
          return {
            entries: [{ type: 'model', id: MODEL_ID, entity: model }],
            descriptor: {
              kind: 'model',
              modelId: MODEL_ID,
              credentialId: target.credentialId ?? null,
            },
            displayLabel: 'gpt-5 (Work Account)',
            harnessLabel: 'OpenAI Subscription',
            modelLabel: 'gpt-5 (Work Account)',
          };
        }
        throw new Error('Unexpected target');
      },
      listAvailableTargets: async () => [],
    } as unknown as ExecutionTargetResolverService;

    const userSettingsStub = {
      getOrCreateDefault: async () => ({}),
    } as unknown as UserSettingsContract;

    const service = new CrossHarnessDelegationService(createFakeLogger(), targetResolverStub, aiContractStub, acpStreamStub, userSettingsStub);

    // 1. Cross-harness delegation: Gemini -> Cursor (gpt-astra-6.3)
    const cursorResult = await service.delegate(
      {
        prompt: 'Implementar parser',
        target: {
          kind: 'acp',
          acpProviderId: CURSOR_ACP_ID,
          modelSlug: 'gpt-astra-6.3',
        },
      },
      {
        callerAgent: geminiAgent,
        workspaceContext: { currentPath: '/tmp/project' },
      },
    );

    expect(cursorResult.__lilka_render).toBe('inline_delegation');
    expect(cursorResult.status).toBe('completed');
    expect(cursorResult.harnessLabel).toBe('Cursor');
    expect(cursorResult.modelLabel).toBe('gpt-astra-6.3');
    expect(cursorResult.resultText).toContain('gpt-astra-6.3');
    expect(cursorResult.toolSteps).toEqual([{ name: 'file_edit', status: 'done' }]);
    expect(capturedAcpCalls[0]?.configOverrides).toEqual({
      model: 'gpt-astra-6.3',
    });
    expect(capturedAcpCalls[0]?.subagentExecutionContext?.currentDepth).toBe(1);
    expect(capturedAcpCalls[0]?.subagentExecutionContext?.disableSelfDelegation).toBe(false);

    // 2. Self-delegation: Gemini (reviewer) -> Gemini (worker) succeeds and sets disableSelfDelegation=true on worker
    const selfResult = await service.delegate(
      {
        prompt: 'Implementar módulo X',
        target: { kind: 'agent', agentId: GEMINI_AGENT_ID },
      },
      {
        callerAgent: geminiAgent,
      },
    );
    expect(selfResult.status).toBe('completed');
    expect(capturedAcpCalls[1]?.subagentExecutionContext?.disableSelfDelegation).toBe(true);

    // 3. Nested self-delegation inside the worker is blocked
    await expect(
      service.delegate(
        {
          prompt: 'Re-delegar para mim mesmo',
          target: { kind: 'agent', agentId: GEMINI_AGENT_ID },
        },
        {
          callerAgent: geminiAgent,
          currentDepth: 1,
          disableSelfDelegation: true,
        },
      ),
    ).rejects.toThrow(/SELF_DELEGATION_NESTING_BLOCKED/);

    // 4. Hard maxDepth=3 guard
    await expect(
      service.delegate(
        {
          prompt: 'Muito profundo',
          target: { kind: 'acp', acpProviderId: CURSOR_ACP_ID },
        },
        {
          callerAgent: geminiAgent,
          currentDepth: 3,
        },
      ),
    ).rejects.toThrow(/DELEGATION_MAX_DEPTH/);

    // 5. Native model + OAuth credentialId delegation
    const modelResult = await service.delegate(
      {
        prompt: 'Revisar arquitetura',
        target: {
          kind: 'model',
          modelId: MODEL_ID,
          credentialId: OAUTH_CRED_ID,
        },
      },
      {
        callerAgent: geminiAgent,
      },
    );
    expect(modelResult.status).toBe('completed');
    expect(modelResult.resultText).toContain(OAUTH_CRED_ID);
    expect(capturedModelCalls[0]?.model.credentialId).toBe(OAUTH_CRED_ID);
  });

  it('evicts an idle warm ACP session on demand', async () => {
    const closed: unknown[] = [];
    const acpStreamStub = {
      closeConnection: async (conn: unknown) => {
        closed.push(conn);
      },
    } as unknown as AcpStreamPort;
    const warm = new AcpWarmSessionService(acpStreamStub, {} as never, {} as never, {} as never, createFakeLogger(), {} as never);
    const sessions = (warm as unknown as { sessions: Map<string, Record<string, unknown>> }).sessions;
    sessions.set('warm-1', {
      warmSessionId: 'warm-1',
      status: 'ready',
      connection: { handle: 'conn-1' },
      lastHeartbeatAt: Date.now() - 5000,
    });

    const evicted = await warm.evictOneIdleSession();
    expect(evicted).toBe(true);
    expect(closed).toHaveLength(1);
    expect(sessions.size).toBe(0);
  });
});
