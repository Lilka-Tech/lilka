import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import {
  createDotAgentsDecisionsClient,
  DotAgentsSdkSyncService,
  importDotAgentsModule,
  resolveDotAgentsAliasPath,
  resolveDotAgentsSdkStorageDir,
} from '@/server/shared/dotagents';
import { DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS } from '@/server/shared/hooks/project-system-one-settings.schema';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import { isDefinedTool } from '@/shared/dotagents-sdk';

const tempDirs: string[] = [];
const originalHome = process.env.LILKA_AGENTS_HOME;
const originalDataDir = process.env.LILKA_DATA_DIR;

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  if (originalHome === undefined) delete process.env.LILKA_AGENTS_HOME;
  else process.env.LILKA_AGENTS_HOME = originalHome;
  if (originalDataDir === undefined) delete process.env.LILKA_DATA_DIR;
  else process.env.LILKA_DATA_DIR = originalDataDir;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe('DotAgents SDK sync, module resolver, decisions client, and runtime context', () => {
  it('syncs @dotagents/sdk to Lilka data dir without writing .sdk/node_modules/tsconfig into .agents/ and resolves aliases cleanly', async () => {
    const userRoot = await createTempDir('dotagents-user-');
    const projectAgents = await createTempDir('dotagents-proj-');
    const dataDir = await createTempDir('dotagents-data-');
    process.env.LILKA_AGENTS_HOME = userRoot;
    process.env.LILKA_DATA_DIR = dataDir;

    // Seed legacy artifacts in both roots to verify cleanup removes them safely
    await mkdir(join(userRoot, '.sdk'), { recursive: true });
    await writeFile(join(userRoot, '.sdk', 'index.ts'), '// legacy', 'utf8');
    await mkdir(join(userRoot, 'node_modules'), { recursive: true });
    await writeFile(join(userRoot, 'node_modules', '.deps-digest'), 'abc\n', 'utf8');
    await writeFile(join(userRoot, 'tsconfig.json'), '{"compilerOptions":{"paths":{"@dotagents/sdk":["./.sdk/index.ts"]}}}\n', 'utf8');

    await mkdir(join(projectAgents, '.sdk'), { recursive: true });
    await writeFile(join(projectAgents, 'tsconfig.json'), '{"compilerOptions":{"paths":{"@dotagents/sdk":["./.sdk/sdk/index.ts"]}}}\n', 'utf8');
    await writeFile(join(projectAgents, '.dotagents.tsconfig.json'), '{}', 'utf8');
    await writeFile(join(projectAgents, '.gitignore'), '.sdk/\n.env\n.env.*\n', 'utf8');

    const sync = new DotAgentsSdkSyncService();
    const first = await sync.syncUserSdk(userRoot);
    expect(first.updated).toBe(true);
    expect(first.sdkRoot).toBe(resolveDotAgentsSdkStorageDir());
    expect(existsSync(join(first.sdkRoot, 'index.ts'))).toBe(true);

    const second = await sync.syncUserSdk(userRoot);
    expect(second.updated).toBe(false);

    // Zero .sdk/, node_modules/, or tsconfig.json created or left behind inside userRoot
    expect(existsSync(join(userRoot, '.sdk'))).toBe(false);
    expect(existsSync(join(userRoot, 'node_modules'))).toBe(false);
    expect(existsSync(join(userRoot, 'tsconfig.json'))).toBe(false);

    await sync.cleanupLegacyAgentsSdkArtifacts(projectAgents);
    expect(existsSync(join(projectAgents, '.sdk'))).toBe(false);
    expect(existsSync(join(projectAgents, 'node_modules'))).toBe(false);
    expect(existsSync(join(projectAgents, 'tsconfig.json'))).toBe(false);
    expect(existsSync(join(projectAgents, '.dotagents.tsconfig.json'))).toBe(false);
    const gitignore = await readFile(join(projectAgents, '.gitignore'), 'utf8');
    expect(gitignore).not.toContain('.sdk/');
    expect(gitignore).not.toContain('.dotagents.tsconfig.json');
    expect(gitignore).toContain('.env');

    await mkdir(join(userRoot, 'tools', 'demo'), { recursive: true });
    await writeFile(
      join(userRoot, 'tools', 'demo', 'ping.ts'),
      `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'ping',
  description: 'Returns pong',
  pack: 'demo',
  input: z.object({ msg: z.string() }),
  async execute(input) { return { pong: input.msg }; },
});
`,
      'utf8',
    );

    await mkdir(join(projectAgents, 'tools', 'demo'), { recursive: true });
    const projectToolPath = join(projectAgents, 'tools', 'demo', 'ping.ts');
    await writeFile(projectToolPath, `export { default } from '@agents/tools/demo/ping';\n`, 'utf8');

    expect(resolveDotAgentsAliasPath('@agents/tools/demo/ping', userRoot)).toBe(join(userRoot, 'tools', 'demo', 'ping.ts'));
    const mod = await importDotAgentsModule<{ default: unknown }>(projectToolPath);
    expect(isDefinedTool(mod.default)).toBe(true);
  });

  it('calls Decisions API (predicate, choice, score) with typed responses', async () => {
    const fetchMock = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      const question = body.questions?.q;
      if (question?.type === 'noul') {
        return new Response(
          JSON.stringify({
            answers: {
              q: { value: true, probability: 0.91, confidence: 0.88 },
            },
          }),
          { status: 200 },
        );
      }
      if (question?.type === 'choice') {
        return new Response(
          JSON.stringify({
            answers: {
              q: {
                choice: 'fast',
                confidence: 0.82,
                probabilities: { fast: 0.82, deep: 0.18 },
              },
            },
          }),
          {
            status: 200,
          },
        );
      }
      return new Response(
        JSON.stringify({
          answers: {
            q: {
              score: 2.5,
              confidence: 0.77,
              probabilities: { '0': 0.1, '1': 0.2, '2': 0.4, '3': 0.3 },
            },
          },
        }),
        {
          status: 200,
        },
      );
    }) as unknown as typeof fetch;

    const client = createDotAgentsDecisionsClient({
      settings: { ...DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS, enabled: true },
      apiKey: 'secret-key',
      fetchImpl: fetchMock,
    });

    const pred = await client.predicate({ prompt: 'Risky?', state: 'rm -rf' });
    expect(pred).toEqual({ value: true, probability: 0.91, confidence: 0.88 });

    const choice = await client.choice({
      prompt: 'Route?',
      state: 'quick question',
      options: [
        { id: 'fast', description: 'Fast path' },
        { id: 'deep', description: 'Deep path' },
      ] as const,
    });
    expect(choice.selectedId).toBe('fast');
    expect(choice.abstained).toBe(false);

    const score = await client.score({
      prompt: 'Severity?',
      state: 'minor typo',
      legend: [
        { id: 'low', label: 'Low', value: 0 },
        { id: 'high', label: 'High', value: 3 },
      ],
    });
    expect(score.expected).toBe(2.5);
  });

  it('builds agnostic DotAgentsContext for agents and subagents with required model and optional supportModel/decisions', async () => {
    const activeModel: AiModelConfig = {
      id: 'model-main',
      name: 'claude-sonnet-4-5',
      provider: { name: 'anthropic', apiKey: 'k', baseUrl: '', authFields: [] },
    };
    const supportModel: AiModelConfig = {
      id: 'model-fast',
      name: 'claude-haiku-4-5',
      provider: { name: 'anthropic', apiKey: 'k', baseUrl: '', authFields: [] },
    };
    const aiPort = { getModelInstanceAsync: async () => ({}) as never };
    const logger = {
      debug: () => {},
      info: () => {},
      warn: () => {},
      error: () => {},
    };
    const factory = new DotAgentsRuntimeContextFactory(logger as never, aiPort as never);

    const agentCtx = await factory.build({
      agentsRoot: '/tmp/.agents',
      activeModel,
      actor: { kind: 'agent', id: 'a1', name: 'lilkagent', depth: 0 },
      host: { workspace: { ok: true } },
    });
    expect(agentCtx.model.id).toBe('anthropic/claude-sonnet-4-5');
    expect(agentCtx.supportModel).toBeUndefined();
    expect(agentCtx.decisions).toBeUndefined();
    expect(agentCtx.actor).toEqual({
      kind: 'agent',
      id: 'a1',
      name: 'lilkagent',
      depth: 0,
    });
    expect(agentCtx.host).toEqual({ workspace: { ok: true } });

    const subagentCtx = await factory.build({
      agentsRoot: '/tmp/.agents',
      activeModel,
      supportModel,
      actor: {
        kind: 'subagent',
        id: 'a2',
        name: 'researcher',
        depth: 1,
        parentRunId: 'run-parent',
        role: 'worker',
      },
    });
    expect(subagentCtx.model.id).toBe('anthropic/claude-sonnet-4-5');
    expect(subagentCtx.supportModel?.id).toBe('anthropic/claude-haiku-4-5');
    expect(subagentCtx.actor.kind).toBe('subagent');
    expect(subagentCtx.actor.depth).toBe(1);

    await expect(
      factory.build({
        agentsRoot: '/tmp/.agents',
      }),
    ).rejects.toThrow('DOTAGENTS_MODEL_UNAVAILABLE');
  });

  it('rejects choice (Jev), embedding, and transcription models as ctx.supportModel while resolving decisions and embeddings from the catalog', async () => {
    const activeModel: AiModelConfig = {
      id: 'model-main',
      name: 'claude-sonnet-4-5',
      provider: { name: 'anthropic', apiKey: 'k', baseUrl: '', authFields: [] },
    };
    const catalog = [
      {
        id: 'model-jev',
        name: 'jev-latest',
        interactionKind: 'choice',
        provider: {
          id: 'p-typesafe',
          name: 'typesafe',
          apiKey: 'ts-key',
          baseUrl: 'https://api.typesafe.ai',
          authFields: [],
          credentials: [],
        },
      },
      {
        id: 'model-haiku',
        name: 'claude-haiku-4-5',
        interactionKind: 'generative',
        provider: {
          id: 'p-anthropic',
          name: 'anthropic',
          apiKey: 'ant-key',
          baseUrl: 'https://api.anthropic.com/v1',
          authFields: [],
          credentials: [],
        },
      },
      {
        id: 'model-embed',
        name: 'nomic-embed-text',
        interactionKind: 'embedding',
        provider: {
          id: 'p-ollama',
          name: 'ollama',
          apiKey: '',
          baseUrl: 'http://localhost:11434/v1',
          authFields: [],
          credentials: [],
        },
      },
    ];
    const fakeDataSource = {
      getRepository: () => ({
        findOne: async ({ where }: { where?: { id?: string; interactionKind?: string } }) =>
          catalog.find((m) => (!where?.id || m.id === where.id) && (!where?.interactionKind || m.interactionKind === where.interactionKind)) ?? null,
        find: async ({ where }: { where?: { name?: string; interactionKind?: string } }) =>
          catalog.filter((m) => (!where?.name || m.name === where.name) && (!where?.interactionKind || m.interactionKind === where.interactionKind)),
        findOneBy: async () => null,
      }),
    };
    const aiPort = { getModelInstanceAsync: async () => ({}) as never };
    const logger = {
      debug: () => {},
      info: () => {},
      warn: () => {},
      error: () => {},
    };
    const factory = new DotAgentsRuntimeContextFactory(logger as never, aiPort as never, fakeDataSource as never);

    // Attempting to assign Jev (choice) as supportModel MUST NOT expose it on ctx.supportModel
    const withJevSupport = await factory.build({
      agentsRoot: '/tmp/.agents',
      activeModel,
      hookModels: {
        support: 'typesafe/jev-latest',
        decisions: 'typesafe/jev-latest',
        embeddings: 'ollama/nomic-embed-text',
      },
    });
    expect(withJevSupport.supportModel).toBeUndefined();
    expect(withJevSupport.decisions).toBeDefined();
    expect(withJevSupport.embeddings?.backend).toBe('ollama');
    expect(withJevSupport.embeddings?.model).toBe('nomic-embed-text');

    // Generative model IS accepted as supportModel
    const withGenSupport = await factory.build({
      agentsRoot: '/tmp/.agents',
      activeModel,
      hookModels: {
        support: 'anthropic/claude-haiku-4-5',
      },
    });
    expect(withGenSupport.supportModel?.id).toBe('anthropic/claude-haiku-4-5');
  });

  it('resolves multimodal slots with precedence override -> Console defaults -> activeModel fallback (input modalities) and honors disabled', async () => {
    const activeOmniConfig: AiModelConfig = {
      id: 'model-omni',
      name: 'gemini-2.5-pro',
      provider: { name: 'google', apiKey: 'g-key', baseUrl: '', authFields: [] },
    };
    const catalog = [
      {
        id: 'model-omni',
        name: 'gemini-2.5-pro',
        interactionKind: 'generative',
        inputModalities: ['text', 'image', 'audio', 'video'],
        outputModalities: ['text'],
        provider: { id: 'p-google', name: 'google', apiKey: 'g-key', baseUrl: '', authFields: [], credentials: [] },
      },
      {
        id: 'model-text-only',
        name: 'deepseek-chat',
        interactionKind: 'generative',
        inputModalities: ['text'],
        outputModalities: ['text'],
        provider: { id: 'p-ds', name: 'deepseek', apiKey: 'd-key', baseUrl: '', authFields: [], credentials: [] },
      },
      {
        id: 'model-img-default',
        name: 'gpt-image-1',
        interactionKind: 'media',
        inputModalities: ['text', 'image'],
        outputModalities: ['image'],
        provider: { id: 'p-openai', name: 'openai', apiKey: 'o-key', baseUrl: '', authFields: [], credentials: [] },
      },
      {
        id: 'model-img-override',
        name: 'gemini-2.5-flash-image',
        interactionKind: 'generative',
        inputModalities: ['text', 'image'],
        outputModalities: ['text', 'image'],
        provider: { id: 'p-google', name: 'google', apiKey: 'g-key', baseUrl: '', authFields: [], credentials: [] },
      },
      {
        id: 'model-tts',
        name: 'tts-1',
        interactionKind: 'media',
        inputModalities: ['text'],
        outputModalities: ['audio'],
        provider: { id: 'p-openai', name: 'openai', apiKey: 'o-key', baseUrl: '', authFields: [], credentials: [] },
      },
      {
        id: 'model-veo',
        name: 'veo-2.0-generate-001',
        interactionKind: 'media',
        inputModalities: ['text', 'image'],
        outputModalities: ['video'],
        provider: { id: 'p-google', name: 'google', apiKey: 'g-key', baseUrl: '', authFields: [], credentials: [] },
      },
      {
        id: 'model-whisper',
        name: 'whisper-1',
        interactionKind: 'transcription',
        inputModalities: ['audio'],
        outputModalities: ['text', 'transcription'],
        provider: { id: 'p-openai', name: 'openai', apiKey: 'o-key', baseUrl: '', authFields: [], credentials: [] },
      },
    ];
    const userSettings = {
      id: 'settings-1',
      transcriptionModelId: 'model-whisper',
      transcriptionCredentialId: null,
      embeddingModelId: null,
      embeddingCredentialId: null,
      defaultCapabilityModels: {
        imageGeneration: { modelId: 'model-img-default', credentialId: null },
        audioGeneration: { modelId: 'model-tts', credentialId: null },
        videoGeneration: { modelId: 'model-veo', credentialId: null },
        transcription: { modelId: 'model-whisper', credentialId: null },
      },
    };
    const fakeDataSource = {
      getRepository: (entity: { name?: string }) => {
        if (entity?.name === 'UserSettingsEntity') {
          return { findOne: async () => userSettings };
        }
        return {
          findOne: async ({ where }: { where?: { id?: string; interactionKind?: string } }) =>
            catalog.find((m) => (!where?.id || m.id === where.id) && (!where?.interactionKind || m.interactionKind === where.interactionKind)) ?? null,
          find: async ({ where }: { where?: { name?: string; interactionKind?: string } }) =>
            catalog.filter((m) => (!where?.name || m.name === where.name) && (!where?.interactionKind || m.interactionKind === where.interactionKind)),
          findOneBy: async () => null,
        };
      },
    };
    const aiPort = {
      getModelInstanceAsync: async () => ({}) as never,
      getImageModelInstanceAsync: async () => ({}) as never,
      getSpeechModelInstanceAsync: async () => ({}) as never,
      getVideoModelInstanceAsync: async () => ({}) as never,
      getTranscriptionModelInstanceAsync: async () => ({}) as never,
    };
    const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
    const factory = new DotAgentsRuntimeContextFactory(logger as never, aiPort as never, fakeDataSource as never);

    // 1. Console defaults populate image/audio/video/transcription; active omni model populates vision/audioInput/videoInput
    const ctxDefault = await factory.build({
      agentsRoot: '/tmp/.agents',
      activeModel: activeOmniConfig,
    });
    expect(ctxDefault.image?.id).toBe('openai/gpt-image-1');
    expect(ctxDefault.audio?.id).toBe('openai/tts-1');
    expect(ctxDefault.video?.id).toBe('google/veo-2.0-generate-001');
    expect(ctxDefault.transcription?.id).toBe('openai/whisper-1');
    expect(ctxDefault.vision?.id).toBe('google/gemini-2.5-pro');
    expect(ctxDefault.audioInput?.id).toBe('google/gemini-2.5-pro');
    expect(ctxDefault.videoInput?.id).toBe('google/gemini-2.5-pro');

    // 2. Explicit override beats Console defaults; 'disabled' suppresses even activeModel fallback; invalid capability is rejected
    const ctxOverride = await factory.build({
      agentsRoot: '/tmp/.agents',
      activeModel: activeOmniConfig,
      models: {
        image: 'google/gemini-2.5-flash-image',
        audio: 'deepseek/deepseek-chat', // lacks audio_generation -> rejected
        vision: 'disabled',
        video: 'disabled',
      },
    });
    expect(ctxOverride.image?.id).toBe('google/gemini-2.5-flash-image');
    expect(ctxOverride.audio).toBeUndefined();
    expect(ctxOverride.vision).toBeUndefined();
    expect(ctxOverride.video).toBeUndefined();
    expect(ctxOverride.audioInput?.id).toBe('google/gemini-2.5-pro');

    // 3. Text-only activeModel does NOT falsely expose vision/audioInput/videoInput
    const ctxTextOnly = await factory.build({
      agentsRoot: '/tmp/.agents',
      activeModel: {
        id: 'model-text-only',
        name: 'deepseek-chat',
        provider: { name: 'deepseek', apiKey: 'd-key', baseUrl: '', authFields: [] },
      },
    });
    expect(ctxTextOnly.vision).toBeUndefined();
    expect(ctxTextOnly.audioInput).toBeUndefined();
    expect(ctxTextOnly.videoInput).toBeUndefined();
  });

  it('resolves global decisions, audio, live (with protocol inference), and text-by-ref clients for out-of-project Handoff sessions', async () => {
    const emptyAgentsHome = await createTempDir('dotagents-global-resolvers-');
    process.env.LILKA_AGENTS_HOME = emptyAgentsHome;

    const catalog = [
      {
        id: 'm-jev',
        name: 'jev-latest',
        interactionKind: 'choice',
        inputModalities: ['text'],
        outputModalities: ['decision:choice', 'decision:noul', 'decision:score'],
        provider: { id: 'p-ts', name: 'typesafe', apiKey: 'ts-key', baseUrl: 'https://api.typesafe.ai', authFields: [], credentials: [] },
      },
      {
        id: 'm-tts',
        name: 'tts-1',
        interactionKind: 'media',
        inputModalities: ['text'],
        outputModalities: ['audio'],
        provider: { id: 'p-oai', name: 'openai', apiKey: 'o-key', baseUrl: 'https://api.openai.com/v1', authFields: [], credentials: [] },
      },
      {
        id: 'm-gemini-live',
        name: 'gemini-live-2.5-flash-preview',
        interactionKind: 'generative',
        inputModalities: ['text', 'image', 'audio', 'video'],
        outputModalities: ['text', 'audio'],
        pipelineTag: 'any-to-any',
        provider: { id: 'p-google', name: 'google', apiKey: 'g-key', baseUrl: 'https://generativelanguage.googleapis.com', authFields: [], credentials: [] },
      },
      {
        id: 'm-oai-realtime',
        name: 'gpt-realtime',
        interactionKind: 'generative',
        inputModalities: ['text', 'audio'],
        outputModalities: ['text', 'audio'],
        provider: { id: 'p-oai', name: 'openai', apiKey: 'o-key', baseUrl: 'https://api.openai.com/v1', authFields: [], credentials: [] },
      },
      {
        id: 'm-local-omni',
        name: 'Qwen3-Omni-30B-A3B-Instruct',
        interactionKind: 'generative',
        inputModalities: ['text', 'image', 'audio', 'video'],
        outputModalities: ['text', 'audio'],
        pipelineTag: 'any-to-any',
        provider: { id: 'p-vllm', name: 'vllm', apiKey: '', baseUrl: 'http://127.0.0.1:18080/v1', authFields: [], credentials: [] },
      },
      {
        id: 'm-or-omni',
        name: 'qwen/qwen2.5-omni-7b',
        interactionKind: 'generative',
        inputModalities: ['text', 'image', 'audio', 'video'],
        outputModalities: ['text', 'audio'],
        pipelineTag: 'any-to-any',
        provider: { id: 'p-or', name: 'openrouter', apiKey: 'or-key', baseUrl: 'https://openrouter.ai/api/v1', authFields: [], credentials: [] },
      },
      {
        id: 'm-vision',
        name: 'gpt-4o',
        interactionKind: 'generative',
        inputModalities: ['text', 'image'],
        outputModalities: ['text'],
        provider: { id: 'p-oai', name: 'openai', apiKey: 'o-key', baseUrl: 'https://api.openai.com/v1', authFields: [], credentials: [] },
      },
    ];
    const userSettings = {
      id: 'settings-global',
      defaultCapabilityModels: {
        decisions: { modelId: 'm-jev', credentialId: null },
        audioGeneration: { modelId: 'm-tts', credentialId: null },
        live: { modelId: 'm-gemini-live', credentialId: null },
        imageInput: { modelId: 'm-vision', credentialId: null },
      },
    };
    const fakeDataSource = {
      getRepository: (entity: { name?: string }) => {
        if (entity?.name === 'UserSettingsEntity') {
          return { findOne: async () => userSettings };
        }
        return {
          findOne: async ({ where }: { where?: { id?: string; interactionKind?: string } }) =>
            catalog.find((m) => (!where?.id || m.id === where.id) && (!where?.interactionKind || m.interactionKind === where.interactionKind)) ?? null,
          find: async ({ where }: { where?: { name?: string; interactionKind?: string } }) =>
            catalog.filter((m) => (!where?.name || m.name === where.name) && (!where?.interactionKind || m.interactionKind === where.interactionKind)),
          findOneBy: async () => null,
        };
      },
    };
    const aiPort = {
      getModelInstanceAsync: async () => ({}) as never,
      getSpeechModelInstanceAsync: async () => ({}) as never,
    };
    const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
    const factory = new DotAgentsRuntimeContextFactory(logger as never, aiPort as never, fakeDataSource as never);

    // Decisions resolver
    expect(await factory.resolveGlobalDecisionsClient()).not.toBeNull();
    expect(await factory.resolveGlobalDecisionsClient('disabled')).toBeNull();
    expect(await factory.resolveGlobalDecisionsClient('m-jev')).not.toBeNull();

    // Audio resolver
    const audioClient = await factory.resolveGlobalAudioClient();
    expect(audioClient?.id).toBe('openai/tts-1');
    expect(await factory.resolveGlobalAudioClient({ modelRef: 'disabled' })).toBeNull();

    // Live resolver + realtimeProtocol inference across all 4 protocols
    const geminiLive = await factory.resolveGlobalLiveClient();
    expect(geminiLive).toMatchObject({
      modelId: 'm-gemini-live',
      modelName: 'gemini-live-2.5-flash-preview',
      providerName: 'google',
      baseUrl: 'https://generativelanguage.googleapis.com',
      apiKey: 'g-key',
      realtimeProtocol: 'gemini_live_ws',
    });

    const openaiLive = await factory.resolveGlobalLiveClient({ modelRef: 'm-oai-realtime' });
    expect(openaiLive?.realtimeProtocol).toBe('openai_realtime_ws');

    const localOmniLive = await factory.resolveGlobalLiveClient({ modelRef: 'm-local-omni' });
    expect(localOmniLive?.realtimeProtocol).toBe('omni_ws');
    expect(localOmniLive?.apiKey).toBeNull();

    const httpOmniLive = await factory.resolveGlobalLiveClient({ modelRef: 'm-or-omni' });
    expect(httpOmniLive?.realtimeProtocol).toBe('omni_http');

    expect(await factory.resolveGlobalLiveClient({ modelRef: 'disabled' })).toBeNull();

    // resolveGlobalTextClientByRef: disabled, explicit ref, fallbackSlot, and primary model fallback
    expect(await factory.resolveGlobalTextClientByRef('disabled', 'imageInput', 'image_input')).toBeNull();

    const explicitVision = await factory.resolveGlobalTextClientByRef('m-vision', null, 'image_input');
    expect(explicitVision?.modelId).toBe('m-vision');

    const fallbackSlotVision = await factory.resolveGlobalTextClientByRef('default', 'imageInput', 'image_input');
    expect(fallbackSlotVision?.modelId).toBe('m-vision');

    const primaryText = await factory.resolveGlobalTextClientByRef('default', null, 'text_generation');
    expect(primaryText).not.toBeNull();
    expect(primaryText?.providerName).toBe('google');
  });
});
