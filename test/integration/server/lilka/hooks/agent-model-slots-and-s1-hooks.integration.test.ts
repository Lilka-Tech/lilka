import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModelMessage } from 'ai';
import { ProjectLilkagentSeedService } from '@/server/lilka/agents/application/services/project-lilkagent.seed.service';
import { CreateAgentSchema, UpdateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { GlobalDefaultAgentSeed } from '@/server/lilka/agents/outbound/seed/global-default-agent.seed';
import { DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { DotAgentsTsHookExecutorService } from '@/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service';
import { DotAgentsHooksSeed } from '@/server/lilka/hooks/outbound/migration/dotagents-hooks.seed';
import { LILKA_HOOKS_PACK_SLUG } from '@/server/lilka/hooks/outbound/packs/lilka-hooks';
import {
  applyHistoryPruneOperations,
  estimateModelMessagesTokens,
  extractHistoryPruneCandidates,
  HistoryPruningProjectionService,
} from '@/server/lilka/messages/domain/services/history-pruning-projection.service';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import { DotAgentsSdkSyncService, parseAgentMarkdown, serializeAgentMarkdown } from '@/server/shared/dotagents';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { PortableAgentCodec } from '@/server/shared/portable/portable-resource.codecs';
import type { DotAgentsContext, DotAgentsDecisionsClient } from '@/shared/dotagents-sdk';
import { normalizeAgentCapabilityModels, resolveCascadedModelSlot } from '@/shared/models/capability-defaults.schema';
import { resolveAutoExposedCapabilityTools } from '@/shared/models/model-pipeline-tasks';

const tempDirs: string[] = [];
const originalAgentsHome = process.env.LILKA_AGENTS_HOME;
const originalLilkaInternal = process.env.LILKA_INTERNAL;

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  if (originalAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
  else process.env.LILKA_AGENTS_HOME = originalAgentsHome;
  if (originalLilkaInternal === undefined) delete process.env.LILKA_INTERNAL;
  else process.env.LILKA_INTERNAL = originalLilkaInternal;

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

function createSilentLogger() {
  return {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  } as never;
}

describe('Frente 1 — Agent multi-model slots & cascade precedence', () => {
  it('validates Agent.capabilityModels in DTOs and rejects legacy topology fields', () => {
    const validCreate = CreateAgentSchema.safeParse({
      name: 'Multimodal Worker',
      capabilityModels: {
        support: 'google/gemini-2.5-flash',
        decisions: 'typesafe/jev-s1',
        image: 'google/imagen-3',
        video: 'disabled',
      },
    });
    expect(validCreate.success).toBe(true);

    const validUpdate = UpdateAgentSchema.safeParse({
      id: '00000000-0000-4000-8000-000000000001',
      capabilityModels: {
        audio: 'openai/tts-1',
        vision: 'google/gemini-2.5-pro',
      },
    });
    expect(validUpdate.success).toBe(true);

    const rejectedLegacy = CreateAgentSchema.safeParse({
      name: 'Legacy Agent',
      decisionModelId: '00000000-0000-4000-8000-000000000009',
    });
    expect(rejectedLegacy.success).toBe(false);

    expect(normalizeAgentCapabilityModels({ support: '  ', image: ' google/imagen-3 ', video: null })).toEqual({
      image: 'google/imagen-3',
    });
    expect(normalizeAgentCapabilityModels({ support: '', video: null })).toBeNull();
  });

  it('round-trips capability_models in AGENT.md without colliding with fallback models[] and syncs support_model', () => {
    const serialized = serializeAgentMarkdown({
      frontmatter: {
        schema: 1,
        name: 'lilkagent',
        description: 'Primary agent',
        models: ['anthropic/claude-sonnet-4', 'openai/gpt-5'],
        capability_models: {
          support: 'google/gemini-2.5-flash',
          decisions: 'typesafe/jev-s1',
          image: 'google/imagen-3',
          audio: 'openai/tts-1',
        },
      } as never,
      systemPrompt: 'System prompt body.',
    });

    const parsed = parseAgentMarkdown(serialized);
    expect(parsed.frontmatter.models).toEqual(['anthropic/claude-sonnet-4', 'openai/gpt-5']);
    expect(parsed.frontmatter.support_model).toBe('google/gemini-2.5-flash');
    expect(parsed.frontmatter.capability_models).toEqual({
      support: 'google/gemini-2.5-flash',
      decisions: 'typesafe/jev-s1',
      image: 'google/imagen-3',
      audio: 'openai/tts-1',
    });

    const portableMd = PortableAgentCodec.serialize({
      metadata: { id: 'agent-1', name: 'lilkagent', description: 'Primary', enabled: true },
      systemPrompt: 'Prompt',
      config: {
        backendRequirements: [],
        modelRequirements: ['anthropic:claude-sonnet-4', 'openai:gpt-5'],
        skillRefs: [],
        mcpRefs: [],
        toolRefs: [],
        skillUseMode: 'progressive',
        mcpUseMode: 'progressive',
        toolUseMode: 'progressive',
        toolExecutionMode: 'sync',
        executionSequence: [],
        capabilityModels: {
          support: 'google/gemini-2.5-flash',
          decisions: 'typesafe/jev-s1',
          video: 'google/veo-2',
        },
        generation: {},
      },
    });
    const decoded = PortableAgentCodec.parse(portableMd);
    expect(decoded.config.modelRequirements).toEqual(['anthropic:claude-sonnet-4', 'openai:gpt-5']);
    expect(decoded.config.supportModel).toBe('google/gemini-2.5-flash');
    expect(decoded.config.capabilityModels).toEqual({
      support: 'google/gemini-2.5-flash',
      decisions: 'typesafe/jev-s1',
      video: 'google/veo-2',
    });
  });

  it('resolves slot cascade strictly as Hook/Tool > Agent > Console and honors disabled boundaries', async () => {
    expect(resolveCascadedModelSlot('hook/m', 'agent/m')).toBe('hook/m');
    expect(resolveCascadedModelSlot('inherit', 'agent/m')).toBe('agent/m');
    expect(resolveCascadedModelSlot(undefined, 'agent/m')).toBe('agent/m');
    expect(resolveCascadedModelSlot('disabled', 'agent/m')).toBe('disabled');
    expect(resolveCascadedModelSlot(undefined, 'disabled')).toBe('disabled');
    expect(resolveCascadedModelSlot('default', 'agent/m')).toBe('default');

    const userRoot = await createTempDir('cascade-user-');
    process.env.LILKA_AGENTS_HOME = userRoot;

    const models = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'primary-chat',
        interactionKind: 'generative',
        inputModalities: ['text'],
        outputModalities: ['text'],
        provider: { name: ProviderName.OPENAI, apiKey: 'sk-test', baseUrl: 'https://api.openai.com/v1', authFields: [] },
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'agent-support',
        interactionKind: 'generative',
        inputModalities: ['text'],
        outputModalities: ['text'],
        provider: { name: ProviderName.GOOGLE, apiKey: 'g-test', baseUrl: 'https://generativelanguage.googleapis.com', authFields: [] },
      },
      {
        id: '33333333-3333-4333-8333-333333333333',
        name: 'hook-support',
        interactionKind: 'generative',
        inputModalities: ['text'],
        outputModalities: ['text'],
        provider: { name: ProviderName.ANTHROPIC, apiKey: 'a-test', baseUrl: 'https://api.anthropic.com', authFields: [] },
      },
      {
        id: '44444444-4444-4444-8444-444444444444',
        name: 'console-image',
        interactionKind: 'media',
        inputModalities: ['text'],
        outputModalities: ['image'],
        provider: { name: ProviderName.OPENAI, apiKey: 'sk-test', baseUrl: 'https://api.openai.com/v1', authFields: [] },
      },
      {
        id: '55555555-5555-4555-8555-555555555555',
        name: 'agent-image',
        interactionKind: 'media',
        inputModalities: ['text'],
        outputModalities: ['image'],
        provider: { name: ProviderName.GOOGLE, apiKey: 'g-test', baseUrl: 'https://generativelanguage.googleapis.com', authFields: [] },
      },
      {
        id: '66666666-6666-4666-8666-666666666666',
        name: 'agent-s1',
        interactionKind: 'choice',
        inputModalities: ['text'],
        outputModalities: ['text'],
        provider: { name: ProviderName.TYPESAFE, apiKey: 'ts-key', baseUrl: 'https://api.typesafe.example', authFields: [] },
      },
    ];

    const fakeDataSource = {
      getRepository: (entity: { name?: string }) => {
        if (entity?.name === 'UserSettingsEntity') {
          return {
            findOne: async () => ({
              defaultCapabilityModels: {
                imageGeneration: { modelId: '44444444-4444-4444-8444-444444444444' },
              },
            }),
          };
        }
        if (entity?.name === 'AgentEntity') {
          return {
            findOne: async () => ({
              id: 'agent-1',
              name: 'lilkagent',
              capabilityModels: {
                support: 'google/agent-support',
                image: 'google/agent-image',
                decisions: 'typesafe/agent-s1',
              },
            }),
          };
        }
        if (entity?.name === 'ModelEntity') {
          return {
            findOne: async ({ where }: { where: { id?: string } }) => models.find((m) => m.id === where?.id) ?? null,
            find: async ({ where }: { where?: { name?: string; interactionKind?: string } }) =>
              models.filter((m) => (!where?.name || m.name === where.name) && (!where?.interactionKind || m.interactionKind === where.interactionKind)),
          };
        }
        return {
          findOne: async () => null,
          findOneBy: async () => null,
          find: async () => [],
        };
      },
    };

    const factory = new DotAgentsRuntimeContextFactory(createSilentLogger(), {} as never, fakeDataSource as never);

    const fromAgent = await factory.build({
      agentId: 'agent-1',
      agentName: 'lilkagent',
      agentsRoot: userRoot,
      activeModel: {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'primary-chat',
        provider: { name: ProviderName.OPENAI, apiKey: 'sk-test', baseUrl: '', authFields: [] },
      },
    });
    expect(fromAgent.supportModel?.id).toBe('google/agent-support');
    expect(fromAgent.image?.id).toBe('google/agent-image');
    expect(fromAgent.decisions).toBeDefined();

    const hookOverrides = await factory.build({
      agentId: 'agent-1',
      agentName: 'lilkagent',
      agentsRoot: userRoot,
      models: {
        support: 'anthropic/hook-support',
        image: 'disabled',
        decisions: 'disabled',
      },
      activeModel: {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'primary-chat',
        provider: { name: ProviderName.OPENAI, apiKey: 'sk-test', baseUrl: '', authFields: [] },
      },
    });
    expect(hookOverrides.supportModel?.id).toBe('anthropic/hook-support');
    expect(hookOverrides.image).toBeUndefined();
    expect(hookOverrides.decisions).toBeUndefined();

    const agentBlocksConsole = await factory.build({
      agentId: 'agent-2',
      agentName: 'strict-agent',
      agentModels: { image: 'disabled' },
      agentsRoot: userRoot,
      allowUnavailableModel: true,
    });
    expect(agentBlocksConsole.image).toBeUndefined();
  });
});

describe('Frente 2 — Capability-driven auto-exposure of media toolsets', () => {
  it('derives media toolsets exclusively for explicitly configured agent slots and respects least privilege', () => {
    const none = resolveAutoExposedCapabilityTools(null);
    expect(none.toolNames).toEqual([]);

    const decisionsOnly = resolveAutoExposedCapabilityTools({
      decisions: 'typesafe/jev-s1',
      support: 'google/gemini-2.5-flash',
    });
    expect(decisionsOnly.toolNames).toEqual([]);

    const mediaEnabled = resolveAutoExposedCapabilityTools({
      image: 'google/imagen-3',
      vision: 'google/gemini-2.5-pro',
      audio: 'openai/tts-1',
      video: 'disabled',
    });
    expect(mediaEnabled.toolNames).toEqual([
      'generate_image',
      'edit_image',
      'analyze_image',
      'describe_image',
      'compare_images',
      'generate_speech',
      'generate_audio',
    ]);
    expect(mediaEnabled.activePacks).toEqual(['media-image', 'media-audio']);

    const readOnlyAgent = resolveAutoExposedCapabilityTools(
      {
        image: 'google/imagen-3',
        vision: 'google/gemini-2.5-pro',
        video: 'google/veo-2',
        videoInput: 'google/gemini-2.5-pro',
      },
      { readOnlyOnly: true },
    );
    expect(readOnlyAgent.toolNames).toEqual(['analyze_image', 'describe_image', 'compare_images', 'analyze_video']);

    const withDenies = resolveAutoExposedCapabilityTools(
      {
        image: 'google/imagen-3',
        audio: 'openai/tts-1',
      },
      { deniedTools: new Set(['edit_image']), deniedPacks: new Set(['media-audio']) },
    );
    expect(withDenies.toolNames).toEqual(['generate_image']);
  });

  it('passes auto-exposed media tools to DiscoveryToolSetBuilder only when tools are enabled and not read-only/curated', async () => {
    const capturedCalls: Array<{ names: string[]; agentModels: unknown }> = [];
    const fakeDiscoveryBuilder = {
      build: async (names: string[], _mcps: string[], opts: { executionScope?: { agentModels?: unknown } }) => {
        capturedCalls.push({ names, agentModels: opts.executionScope?.agentModels });
        return { search_tools: { description: 'search', execute: async () => ({}) } };
      },
    };
    const fakeRegistry = {
      get: (name: string) => ({
        name,
        readOnly: name === 'file_read' || name === 'analyze_image',
      }),
    };
    const adapter = new ToolSetBuilderAdapter(
      createSilentLogger(),
      new ToolSetBuilderService(createSilentLogger()),
      fakeDiscoveryBuilder as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      fakeRegistry as never,
    );

    const writePermission = [{ kind: 'tool', tool: { name: 'file_write', kind: 'builtin' } }] as never;
    await adapter.buildToolSet(writePermission, {
      toolUseMode: AgentCapabilityMode.DISCOVERY,
      agentCapabilityModels: { image: 'google/imagen-3', audio: 'openai/tts-1', decisions: 'typesafe/jev-s1' },
    });
    expect(capturedCalls[0]?.names).toContain('generate_image');
    expect(capturedCalls[0]?.names).toContain('generate_speech');
    expect(capturedCalls[0]?.names).not.toContain('decide_choice');
    expect(capturedCalls[0]?.agentModels).toEqual({ image: 'google/imagen-3', audio: 'openai/tts-1', decisions: 'typesafe/jev-s1' });

    const readOnlyPermission = [{ kind: 'tool', tool: { name: 'file_read', kind: 'builtin' } }] as never;
    await adapter.buildToolSet(readOnlyPermission, {
      toolUseMode: AgentCapabilityMode.DISCOVERY,
      agentCapabilityModels: { image: 'google/imagen-3', vision: 'google/gemini-2.5-pro' },
    });
    expect(capturedCalls[1]?.names).toContain('analyze_image');
    expect(capturedCalls[1]?.names).not.toContain('generate_image');

    await adapter.buildToolSet([], {
      engineCapabilities: { engineKind: 'traditional', supportsTools: false, supportsStructuredToolResults: false },
      agentCapabilityModels: { image: 'google/imagen-3' },
    });
    expect(capturedCalls.length).toBe(2);
  });
});

async function setupPackExecutorFixture(options?: { decisions?: DotAgentsDecisionsClient; supportText?: string }) {
  const userRoot = await createTempDir('s1-hooks-user-');
  const projectWorkspace = await createTempDir('s1-hooks-project-');
  process.env.LILKA_AGENTS_HOME = userRoot;

  const fakeDataSource = {
    getRepository: () => ({
      findOneBy: async ({ id }: { id: string }) => (id === 'proj-1' ? { id: 'proj-1', localFolderPath: projectWorkspace } : null),
      findOne: async () => null,
      find: async () => [],
    }),
  };

  const sdkSync = new DotAgentsSdkSyncService();
  const loader = new DotAgentsHookLoaderService(fakeDataSource as never, sdkSync);
  await new DotAgentsHooksSeed(loader, sdkSync).runBootstrap();

  const agentDir = join(projectWorkspace, '.agents', 'agents', 'lilkagent');
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, 'AGENT.md'), `---\nschema: 1\nname: lilkagent\nhook_pack: ${LILKA_HOOKS_PACK_SLUG}\n---\n\nPrimary agent\n`, 'utf8');
  await loader.writeAgentBindings({
    projectId: 'proj-1',
    agentName: 'lilkagent',
    hookPack: LILKA_HOOKS_PACK_SLUG,
  });
  const fakeContextFactory = {
    build: async (input: { agentsRoot: string; projectRoot?: string | null; conversationId?: string | null; actor?: DotAgentsContext['actor'] }) => {
      const ctx: DotAgentsContext<Record<string, unknown>> = {
        model: {
          id: 'test/primary',
          provider: 'test',
          generateText: async () => ({ text: 'primary' }),
          generateObject: async () => ({ object: {} as never }),
        },
        ...(options?.supportText !== undefined
          ? {
              supportModel: {
                id: 'test/support',
                provider: 'test',
                generateText: async () => ({ text: options.supportText! }),
                generateObject: async () => ({ object: {} as never }),
              },
            }
          : {}),
        ...(options?.decisions ? { decisions: options.decisions } : {}),
        actor: input.actor ?? { kind: 'agent', id: 'agent-1', name: 'lilkagent', depth: 0 },
        workspace: {
          projectId: 'proj-1',
          projectRoot: input.projectRoot ?? projectWorkspace,
          agentsRoot: input.agentsRoot,
          globalAgentsRoot: userRoot,
          cwd: projectWorkspace,
        },
        session: {
          runId: 'run-1',
          conversationId: input.conversationId ?? 'conv-s1',
          taskId: null,
          principal: 'user-1',
        },
        log: createSilentLogger(),
        host: {},
      };
      return ctx;
    },
  };

  const executor = new DotAgentsTsHookExecutorService(createSilentLogger(), loader, fakeContextFactory as never, fakeDataSource as never);
  return { executor, projectWorkspace };
}

describe('Frente 3 — System 1 hooks (tool_error_triage & context_history_pruner)', () => {
  it('classifies tool errors via S1, breaks loops on 3rd repeat, and distills >4KB logs preserving exitCode and tail', async () => {
    let choiceCalls = 0;
    const decisions: DotAgentsDecisionsClient = {
      predicate: async () => ({ value: false, probability: 0.1 }),
      score: async () => ({ expected: 0.5, probabilities: {} }),
      choice: async () => {
        choiceCalls += 1;
        return { selectedId: 'missing_prerequisite', abstained: false, confidence: 0.94 };
      },
    };

    const { executor } = await setupPackExecutorFixture({
      decisions,
      supportText: '- Root cause: missing dependency foo\n- Failing exitCode: 127',
    });

    const largeStderr = `${'noise-line\n'.repeat(450)}Error: Cannot find module 'foo' at src/index.ts:42\nCommand failed with exit code 127`;
    const runError = () =>
      executor.executeForEvent({
        eventName: 'tool_calling_error',
        event: {
          boundary: 'tool',
          phase: 'error',
          operationId: 'op-err',
          planRevision: 0,
          projectId: 'proj-1',
          agentName: 'lilkagent',
          conversationId: 'conv-loop-test',
          toolName: 'run_command',
          toolStatus: 'error',
        },
        state: {
          toolInput: { command: 'bun test' },
          toolOutput: { output: { exitCode: 127, stderr: largeStderr } },
          toolError: { code: 'COMMAND_FAILED', message: 'Command failed with exit code 127' },
        },
      });

    const first = await runError();
    const firstOutput = (first.state.toolOutput as { output: Record<string, unknown> }).output;
    expect(firstOutput.success).toBe(false);
    expect(firstOutput.code).toBe('COMMAND_FAILED');
    expect(firstOutput.exitCode).toBe(127);
    expect(String(firstOutput.error)).toContain('Root cause: missing dependency foo');
    expect(String(firstOutput.error)).toContain('exit code 127');
    expect(firstOutput.triage as { category: string; classifier: string; repeatCount: number }).toMatchObject({
      category: 'missing_prerequisite',
      classifier: 's1',
      repeatCount: 1,
    });

    await runError();
    const third = await runError();
    const thirdOutput = (third.state.toolOutput as { output: Record<string, unknown> }).output;
    expect(thirdOutput.triage as { category: string; classifier: string; repeatCount: number }).toMatchObject({
      category: 'loop_detected',
      classifier: 'loop_guard',
      repeatCount: 3,
    });
    expect(choiceCalls).toBe(2);

    process.env.LILKA_INTERNAL = '1';
    const bypassed = await runError();
    expect(bypassed.traces).toEqual([]);
  });

  it('prunes outbound history non-destructively with KV-cache watermark hysteresis, deterministic stage, and S1 askMany masking', async () => {
    const askManyInputs: Array<{ questionIds: string[] }> = [];
    const decisions: DotAgentsDecisionsClient = {
      predicate: async () => ({ value: false, probability: 0.1 }),
      score: async () => ({ expected: 0.5, probabilities: {} }),
      choice: async () => ({ selectedId: 'mask', abstained: false, confidence: 0.9 }),
      askMany: async ({ questions }) => {
        askManyInputs.push({ questionIds: questions.map((q) => q.id) });
        return Object.fromEntries(
          questions.map((q) => [
            q.id,
            {
              kind: 'choice' as const,
              selectedId: q.id === 'call-keep' ? 'keep' : 'mask',
              abstained: false,
              confidence: 0.92,
            },
          ]),
        );
      },
    };

    const { executor } = await setupPackExecutorFixture({ decisions });

    const originalMessages: ModelMessage[] = [
      { role: 'user', content: 'Turn 1: read config and logs' },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'R'.repeat(1_200) },
          { type: 'tool-call', toolCallId: 'call-read-1', toolName: 'read_file', input: { path: 'src/app.ts' } },
        ],
      } as ModelMessage,
      {
        role: 'tool',
        content: [{ type: 'tool-result', toolCallId: 'call-read-1', toolName: 'read_file', output: { type: 'text', value: 'A'.repeat(1_600) } }],
      } as ModelMessage,
      { role: 'user', content: 'Turn 2: inspect logs and critical schema' },
      {
        role: 'assistant',
        content: [
          { type: 'tool-call', toolCallId: 'call-noise', toolName: 'run_command', input: { cmd: 'ls -la', payload: 'X'.repeat(2_400) } },
          { type: 'tool-call', toolCallId: 'call-keep', toolName: 'grep_search', input: { query: 'payment' } },
          { type: 'tool-call', toolCallId: 'call-read-2', toolName: 'read_file', input: { path: 'src/app.ts' } },
        ],
      } as ModelMessage,
      {
        role: 'tool',
        content: [
          { type: 'tool-result', toolCallId: 'call-noise', toolName: 'run_command', output: { type: 'error-text', value: 'N'.repeat(2_200) } },
          { type: 'tool-result', toolCallId: 'call-keep', toolName: 'grep_search', output: { type: 'text', value: 'K'.repeat(1_600) } },
          { type: 'tool-result', toolCallId: 'call-read-2', toolName: 'read_file', output: { type: 'text', value: 'B'.repeat(900) } },
        ],
      } as ModelMessage,
      { role: 'user', content: 'Turn 3: recent turn' },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Recent thinking must stay' },
          { type: 'text', text: 'Working...' },
        ],
      } as ModelMessage,
      { role: 'user', content: 'Turn 4: finish payment fix' },
    ];

    const snapshotBefore = JSON.stringify(originalMessages);
    const totalTokens = estimateModelMessagesTokens(originalMessages);

    const fakeSink = {
      execute: async (event: never, state: Record<string, unknown>) => {
        const outcome = await executor.executeForEvent({
          eventName: 'context_history_prune',
          event,
          state,
        });
        return outcome.state;
      },
    };
    const projection = new HistoryPruningProjectionService(createSilentLogger(), fakeSink as never);

    const belowWatermark = await projection.pruneOutboundMessages({
      messages: originalMessages,
      contextWindow: totalTokens * 3,
      currentGoal: 'finish payment fix',
      stepNumber: 0,
      isMidTurn: false,
      projectId: 'proj-1',
      agentName: 'lilkagent',
      conversationId: 'conv-prune-1',
    });
    expect(belowWatermark.appliedOperations).toBe(0);
    expect(belowWatermark.messages).toBe(originalMessages);
    expect(askManyInputs.length).toBe(0);

    const aboveWatermark = await projection.pruneOutboundMessages({
      messages: originalMessages,
      contextWindow: Math.floor(totalTokens / 0.72),
      currentGoal: 'finish payment fix',
      stepNumber: 0,
      isMidTurn: false,
      projectId: 'proj-1',
      agentName: 'lilkagent',
      conversationId: 'conv-prune-1',
    });

    expect(aboveWatermark.appliedOperations).toBeGreaterThan(0);
    expect(aboveWatermark.estimatedTokensAfter).toBeLessThan(aboveWatermark.estimatedTokensBefore);
    expect(JSON.stringify(originalMessages)).toBe(snapshotBefore);

    const oldAssistantParts = aboveWatermark.messages[1].content as Array<{ type: string }>;
    expect(oldAssistantParts.some((p) => p.type === 'reasoning')).toBe(false);

    const recentAssistantParts = aboveWatermark.messages[7].content as Array<{ type: string }>;
    expect(recentAssistantParts.some((p) => p.type === 'reasoning')).toBe(true);

    const read1ToolResult = (aboveWatermark.messages[2].content as Array<{ output: { value: string } }>)[0];
    expect(read1ToolResult.output.value).toContain('superseded read of src/app.ts');

    const turn2ToolResults = aboveWatermark.messages[5].content as Array<{ toolCallId: string; output: { value: string } }>;
    const noiseResult = turn2ToolResults.find((p) => p.toolCallId === 'call-noise');
    const keepResult = turn2ToolResults.find((p) => p.toolCallId === 'call-keep');
    expect(noiseResult?.output.value).toContain('[pruned tool_result: run_command');
    expect(keepResult?.output.value).toBe('K'.repeat(1_600));

    const turn2Calls = aboveWatermark.messages[4].content as Array<{ toolCallId: string; input: Record<string, unknown> }>;
    const noiseCall = turn2Calls.find((p) => p.toolCallId === 'call-noise');
    expect(noiseCall?.input).toMatchObject({ pruned: true, toolName: 'run_command' });
    expect(askManyInputs.length).toBe(1);

    const candidates = extractHistoryPruneCandidates(originalMessages);
    const directApplied = applyHistoryPruneOperations(originalMessages, []);
    expect(candidates.length).toBeGreaterThan(0);
    expect(directApplied.appliedCount).toBe(0);
  });

  it('merges guard_destructive_shell into lilka-hooks, retires legacy default-safety, and plugs lilka-hooks into global and project lilkagent', async () => {
    const userRoot = await createTempDir('unified-pack-user-');
    const projectWorkspace = await createTempDir('unified-pack-project-');
    process.env.LILKA_AGENTS_HOME = userRoot;

    const legacyDir = join(userRoot, 'hooks', 'default-safety');
    await mkdir(legacyDir, { recursive: true });
    await writeFile(join(legacyDir, 'index.ts'), 'export default {};\n', 'utf8');
    await writeFile(join(legacyDir, 'guard_destructive_shell.ts'), 'export default {};\n', 'utf8');
    await writeFile(join(legacyDir, 'tool_error_advisor.ts'), 'export default {};\n', 'utf8');

    const fakeDataSource = {
      isInitialized: true,
      getRepository: () => ({
        findOneBy: async ({ id }: { id: string }) => (id === 'proj-1' ? { id: 'proj-1', localFolderPath: projectWorkspace } : null),
        findOne: async () => null,
        find: async () => [],
      }),
    };

    const sdkSync = new DotAgentsSdkSyncService();
    const loader = new DotAgentsHookLoaderService(fakeDataSource as never, sdkSync);
    await new DotAgentsHooksSeed(loader, sdkSync).runBootstrap();

    expect(existsSync(legacyDir)).toBe(false);
    const globalPacks = await loader.listGlobalHookPacks();
    expect(globalPacks.packs.map((pack) => pack.slug)).toEqual([LILKA_HOOKS_PACK_SLUG]);
    expect(globalPacks.packs[0]?.hooks.map((hook) => hook.slug)).toContain('guard_destructive_shell');

    const globalSeed = new GlobalDefaultAgentSeed(
      { execute: async () => [{ id: 'global-agent-1', name: 'lilkagent', scopeProjectId: null, systemPrompt: 'custom', description: 'desc' }] } as never,
      { execute: async () => ({ id: 'global-agent-1' }) } as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      loader,
    );
    await globalSeed.runBootstrap();

    const globalBindings = await loader.readAgentBindings({ projectId: null, agentName: 'lilkagent' });
    expect(globalBindings?.hookPack).toBe(LILKA_HOOKS_PACK_SLUG);

    const projectAgentDir = join(projectWorkspace, '.agents', 'agents', 'lilkagent');
    await mkdir(projectAgentDir, { recursive: true });
    await writeFile(join(projectAgentDir, 'AGENT.md'), '---\nschema: 1\nname: lilkagent\nhook_pack: default-safety\n---\n\nProject agent\n', 'utf8');

    const projectSeed = new ProjectLilkagentSeedService(
      createSilentLogger(),
      { execute: async () => [{ id: 'proj-agent-1', name: 'lilkagent', scopeProjectId: 'proj-1', systemPrompt: 'custom prompt' }] } as never,
      { execute: async () => ({ id: 'proj-agent-1' }) } as never,
      { execute: async () => ({ id: 'proj-agent-1' }) } as never,
      { execute: async () => null } as never,
      { execute: async () => null } as never,
      fakeDataSource as never,
      undefined,
      undefined,
      undefined,
      undefined,
      loader,
    );
    await projectSeed.ensureForProject('proj-1');

    const projectBindings = await loader.readAgentBindings({ projectId: 'proj-1', agentName: 'lilkagent' });
    expect(projectBindings?.hookPack).toBe(LILKA_HOOKS_PACK_SLUG);
    const projectAgentMd = await readFile(join(projectAgentDir, 'AGENT.md'), 'utf8');
    expect(projectAgentMd).toContain(`hook_pack: ${LILKA_HOOKS_PACK_SLUG}`);

    const { executor } = await setupPackExecutorFixture();
    const blocked = await executor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'op-shell-danger',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        toolName: 'run_command',
      },
      state: {
        toolInput: { command: 'rm -rf /' },
      },
    });
    expect(blocked.blocked?.reason).toContain('destructive shell command');
  }, 15_000);

  it('fast-paths benign shell commands in guard_destructive_shell without invoking S1 while consulting S1 for risky commands', async () => {
    const predicateCommands: string[] = [];
    const decisions: DotAgentsDecisionsClient = {
      predicate: async ({ state }) => {
        predicateCommands.push(state);
        return { value: state.includes('git push --force'), probability: 0.95, confidence: 0.95 };
      },
      score: async () => ({ expected: 0, probabilities: {} }),
      choice: async () => ({ selectedId: null, abstained: true }),
    };

    const { executor } = await setupPackExecutorFixture({ decisions });

    const benignCommands = [
      'ls -la',
      'cat package.json',
      'pwd',
      'git status',
      'git diff --stat',
      'git log -n 5',
      'bun test test/unit',
      'npm test',
      'pytest -q',
      'rg TODO src/',
      'tsc --noEmit',
      'biome check src/',
    ];
    for (const command of benignCommands) {
      const outcome = await executor.executeForEvent({
        eventName: 'tool_calling_before',
        event: {
          boundary: 'tool',
          phase: 'before',
          operationId: `op-benign-${command}`,
          planRevision: 0,
          projectId: 'proj-1',
          agentName: 'lilkagent',
          toolName: 'run_shell',
        },
        state: { toolInput: { command } },
      });
      expect(outcome.blocked).toBeUndefined();
    }
    expect(predicateCommands).toEqual([]);

    const riskyAllowed = await executor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'op-risky-rm',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        toolName: 'run_shell',
      },
      state: { toolInput: { command: 'rm -rf ./tmp-cache' } },
    });
    expect(riskyAllowed.blocked).toBeUndefined();
    expect(predicateCommands).toEqual(['rm -rf ./tmp-cache']);

    const riskyBlocked = await executor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'op-risky-push',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        toolName: 'run_shell',
      },
      state: { toolInput: { command: 'git push --force origin main' } },
    });
    expect(riskyBlocked.blocked?.reason).toContain('safety hook');
    expect(predicateCommands).toEqual(['rm -rf ./tmp-cache', 'git push --force origin main']);
  });

  it('enforces lastPrunedAtTokens hysteresis and avoids slice(0, 16) starvation in context_history_pruner', async () => {
    const askedBatches: string[][] = [];
    const keptIds = new Set(Array.from({ length: 16 }, (_, idx) => `call-keep-${idx + 1}`));
    const decisions: DotAgentsDecisionsClient = {
      predicate: async () => ({ value: false, probability: 0.1 }),
      score: async () => ({ expected: 0, probabilities: {} }),
      choice: async () => ({ selectedId: 'mask', abstained: false, confidence: 0.9 }),
      askMany: async ({ questions }) => {
        askedBatches.push(questions.map((q) => q.id));
        return Object.fromEntries(
          questions.map((q) => [
            q.id,
            {
              kind: 'choice' as const,
              selectedId: keptIds.has(q.id) ? 'keep' : 'mask',
              abstained: false,
              confidence: 0.92,
            },
          ]),
        );
      },
    };

    const { executor } = await setupPackExecutorFixture({ decisions });

    const candidates = [
      ...Array.from({ length: 16 }, (_, idx) => ({
        messageIndex: idx,
        partIndex: 0,
        kind: 'tool-result' as const,
        toolCallId: `call-keep-${idx + 1}`,
        toolName: 'grep_search',
        charLength: 10_000,
        estimatedTokens: 3_200,
        ageTurns: 10,
        preview: `kept-${idx + 1}`,
      })),
      {
        messageIndex: 16,
        partIndex: 0,
        kind: 'tool-result' as const,
        toolCallId: 'call-giant-17',
        toolName: 'run_shell',
        charLength: 8_000,
        estimatedTokens: 2_600,
        ageTurns: 9,
        preview: 'giant-17',
      },
      {
        messageIndex: 17,
        partIndex: 0,
        kind: 'tool-result' as const,
        toolCallId: 'call-giant-18',
        toolName: 'run_shell',
        charLength: 8_000,
        estimatedTokens: 2_600,
        ageTurns: 8,
        preview: 'giant-18',
      },
    ];

    // 1. Hysteresis blocks pruning when growth since lastPrunedAtTokens < 12_000
    const skippedByHysteresis = await executor.executeForEvent({
      eventName: 'context_history_prune',
      event: {
        boundary: 'context',
        phase: 'before',
        operationKind: 'prune',
        operationId: 'op-prune-hysteresis',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-hysteresis-starvation',
      },
      state: {
        context: {
          estimatedTokens: 65_000,
          contextWindow: 100_000,
          utilizationRatio: 0.65,
          stepNumber: 3,
          isMidTurn: false,
          currentGoal: 'finish task',
          lastPrunedAtTokens: 58_000,
          items: candidates,
        },
      },
    });
    expect(skippedByHysteresis.state.pruneOperations).toBeUndefined();
    expect(askedBatches).toEqual([]);

    // 2. When growth >= 12_000, candidates #17 and #18 are NOT starved even if #1..#16 are all 'keep'
    const pruned = await executor.executeForEvent({
      eventName: 'context_history_prune',
      event: {
        boundary: 'context',
        phase: 'before',
        operationKind: 'prune',
        operationId: 'op-prune-unstarved',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-hysteresis-starvation',
      },
      state: {
        context: {
          estimatedTokens: 72_000,
          contextWindow: 100_000,
          utilizationRatio: 0.72,
          stepNumber: 4,
          isMidTurn: false,
          currentGoal: 'finish task',
          lastPrunedAtTokens: 58_000,
          items: candidates,
        },
      },
    });
    const ops = (pruned.state.pruneOperations as Array<{ op: string; toolCallId?: string }>) ?? [];
    expect(ops.map((o) => o.toolCallId).sort()).toEqual(['call-giant-17', 'call-giant-18']);
    expect(askedBatches).toHaveLength(2);
    expect(askedBatches[1]).toEqual(['call-giant-17', 'call-giant-18']);

    // 3. Subsequent pass skips the 16 already-decided 'keep' IDs without re-asking S1 about them
    const nextPass = await executor.executeForEvent({
      eventName: 'context_history_prune',
      event: {
        boundary: 'context',
        phase: 'before',
        operationKind: 'prune',
        operationId: 'op-prune-next',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-hysteresis-starvation',
      },
      state: {
        context: {
          estimatedTokens: 72_000,
          contextWindow: 100_000,
          utilizationRatio: 0.72,
          stepNumber: 5,
          isMidTurn: false,
          currentGoal: 'finish task',
          lastPrunedAtTokens: 58_000,
          items: [
            ...candidates.slice(0, 16),
            {
              messageIndex: 18,
              partIndex: 0,
              kind: 'tool-result' as const,
              toolCallId: 'call-new-19',
              toolName: 'run_shell',
              charLength: 9_000,
              estimatedTokens: 3_000,
              ageTurns: 6,
              preview: 'new-19',
            },
          ],
        },
      },
    });
    expect(askedBatches).toHaveLength(3);
    expect(askedBatches[2]).toEqual(['call-new-19']);
    expect(((nextPass.state.pruneOperations as Array<{ toolCallId?: string }>) ?? []).map((o) => o.toolCallId)).toEqual(['call-new-19']);
  });

  it('memoizes DB lookups in DotAgentsRuntimeContextFactory across repeated hot tool calls while preserving fresh per-call signal and toolCallId', async () => {
    const userRoot = await createTempDir('ctx-cache-user-');
    process.env.LILKA_AGENTS_HOME = userRoot;

    let dbQueries = 0;
    const models = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'primary-chat',
        interactionKind: 'generative',
        inputModalities: ['text'],
        outputModalities: ['text'],
        provider: { name: ProviderName.OPENAI, apiKey: 'sk-test', baseUrl: 'https://api.openai.com/v1', authFields: [] },
      },
    ];
    const fakeDataSource = {
      getRepository: (entity: { name?: string }) => ({
        findOne: async ({ where }: { where?: { id?: string } } = {}) => {
          dbQueries += 1;
          if (entity?.name === 'UserSettingsEntity') return { id: 'settings-1', defaultCapabilityModels: {} };
          if (entity?.name === 'AgentEntity') return { id: 'agent-1', name: 'lilkagent', capabilityModels: null };
          if (entity?.name === 'ModelEntity') return models.find((m) => m.id === where?.id) ?? null;
          return null;
        },
        findOneBy: async () => {
          dbQueries += 1;
          return { id: 'proj-1', subprojects: [] };
        },
        find: async () => {
          dbQueries += 1;
          return [];
        },
      }),
    };

    const factory = new DotAgentsRuntimeContextFactory(createSilentLogger(), {} as never, fakeDataSource as never);
    const activeModel = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'primary-chat',
      provider: { name: ProviderName.OPENAI, apiKey: 'sk-test', baseUrl: '', authFields: [] },
    };

    const c1 = new AbortController();
    const ctx1 = await factory.build({
      projectId: 'proj-1',
      agentId: 'agent-1',
      agentName: 'lilkagent',
      agentsRoot: userRoot,
      activeModel,
      signal: c1.signal,
      toolCallId: 'call-1',
    });
    const queriesAfterFirstBuild = dbQueries;
    expect(queriesAfterFirstBuild).toBeGreaterThan(0);

    const c2 = new AbortController();
    for (let i = 2; i <= 10; i += 1) {
      const ctxN = await factory.build({
        projectId: 'proj-1',
        agentId: 'agent-1',
        agentName: 'lilkagent',
        agentsRoot: userRoot,
        activeModel,
        signal: c2.signal,
        toolCallId: `call-${i}`,
      });
      expect(ctxN.model.id).toBe(ctx1.model.id);
      expect(ctxN.signal).toBe(c2.signal);
      expect(ctxN.session.toolCallId).toBe(`call-${i}`);
    }
    expect(dbQueries).toBe(queriesAfterFirstBuild);

    factory.invalidateCache();
    await factory.build({
      projectId: 'proj-1',
      agentId: 'agent-1',
      agentName: 'lilkagent',
      agentsRoot: userRoot,
      activeModel,
    });
    expect(dbQueries).toBeGreaterThan(queriesAfterFirstBuild);
  });
});
