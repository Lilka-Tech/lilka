import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { type INestApplication, Injectable } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MockLanguageModelV3 } from 'ai/test';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { AcpsModule } from '@/server/lilka/acps/acps.module';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { MemoriesModule } from '@/server/lilka/memories/memories.module';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { ConversationCompactionEntity } from '@/server/lilka/messages/domain/entities/conversation-compaction.entity';
import { ConversationGenerationRunEntity } from '@/server/lilka/messages/domain/entities/conversation-generation-run.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { LinkAgentToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ProvidersModule } from '@/server/lilka/providers/providers.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { DotAgentsScriptToolsSeed } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { WorkspaceToolsModule } from '@/server/lilka/tools/workspace-tools.module';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { DesktopTrpcContext } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { lilkaSqliteTypeOrmRoot } from '../../../shared/lilka-sqlite-test-db';
import { MockAiAdapter } from './mocks/mock-ai.adapter';

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
  async runBootstrap() {}
  async runPostListenBootstrap() {}
}

export interface ChatE2EContext {
  app: INestApplication;
  baseUrl: string;
  mockAi: MockAiAdapter;
}

export async function createChatE2EServer(options: { realProvider?: boolean; databasePath?: string } = {}): Promise<ChatE2EContext> {
  const mockAi = new MockAiAdapter();

  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({ ...lilkaSqliteTypeOrmRoot(), ...(options.databasePath ? { database: options.databasePath } : {}) }),
      TRPCModule.forRoot({ context: DesktopTrpcContext }),
      GlobalModule,
      LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }),
      ProvidersModule,
      ModelsModule,
      UserSettingsModule,
      AgentsModule,
      AcpsModule,
      ConversationsModule,
      MessagesModule,
      ToolsModule,
      WorkspaceToolsModule,
      SkillsModule,
      CommandsModule,
      StepsModule,
      MemoriesModule,
      FilesystemModule,
      OAuthConnectionsModule,
    ],
  });

  // The actual adapter remains available for the Action Surface SDK fixture.
  builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed);
  builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed);
  builder.overrideProvider(ToolBootstrapService).useClass(NoOpSeed);
  builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication(new FastifyAdapter());

  const surfaceRequests: LanguageModelV3CallOptions[] = [];
  const surfaceQueue: unknown[] = [];
  const surfaceEffects: string[] = [];
  const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 4, text: 4, reasoning: 0 } };
  const surfaceModel = new MockLanguageModelV3({
    doGenerate: async (request) => {
      surfaceRequests.push(request);
      const output = surfaceQueue.shift();
      if (!output) throw new Error('No System 2 Action Surface fixture');
      return { content: [{ type: 'text', text: JSON.stringify(output) }], finishReason: { unified: 'stop', raw: 'stop' }, usage, warnings: [] };
    },
    doStream: async (request) => {
      surfaceRequests.push(request);
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 's2-response' });
            controller.enqueue({ type: 'text-delta', id: 's2-response', delta: 'Action Surface S2 verified content' });
            controller.enqueue({ type: 'text-end', id: 's2-response' });
            controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage });
            controller.close();
          },
        }),
      };
    },
  });
  if (!options.realProvider) {
    const ai = app.get(AiContract);
    const actualGenerate = ai.generateStream.bind(ai);
    ai.generateStream = (params) => (params.agent.name === 'Action Surface S2 E2E Agent' ? actualGenerate(params) : mockAi.generateStream(params));
    const port = (ai as unknown as { aiPort: AiPort }).aiPort;
    const originalModel = port.getModelInstanceAsync.bind(port);
    port.getModelInstanceAsync = async (config) => (config.name === 'action-surface-s2-fixture' ? surfaceModel : originalModel(config));
  }
  let surfaceAgentId: string | undefined;
  let delegatedAgentId: string | undefined;
  // Keep the choice transport deterministic while exercising the real chat run,
  // SystemOneChatAdapter, choice codec, Tool invocation and persistence paths.
  const choiceRequests: Array<Record<string, any>> = [];
  const choiceQueue: string[] = [];
  let toolEffects = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, options?: RequestInit) => {
    if (String(url) !== 'https://e2e-typesafe.local/v1/systemone') return originalFetch(url, options);
    const request = JSON.parse(String(options?.body));
    choiceRequests.push(request);
    const [question, definition] = Object.entries(request.questions)[0] as [string, { criteria: Record<string, string> }];
    const selected = choiceQueue.shift();
    if (!selected) return Response.json({ error: 'No choice fixture' }, { status: 500 });
    if (selected === 'wait:abort') {
      return new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    }
    const resultIds = Object.keys(definition.criteria).filter((id) => id.startsWith('result:'));
    const choice = selected === 'result:first' ? resultIds[0] : selected === 'result:last' ? resultIds.at(-1) : selected;
    return Response.json({ answers: { [question]: { type: 'choice', choice } } });
  }) as typeof fetch;
  const toolBuilder = app.get(ToolSetBuilderContract);
  const originalBuildToolSet = toolBuilder.buildToolSet.bind(toolBuilder);
  let choiceAgentId: string | undefined;
  toolBuilder.buildToolSet = async (permissions, options) => {
    if (options?.agentId === surfaceAgentId || options?.agentId === delegatedAgentId)
      return {
        fixture_echo: {
          description: 'Echo generated content',
          inputSchema: { type: 'object', properties: { content: { type: 'string' } }, required: ['content'], additionalProperties: false },
          execute: async ({ content }: { content: string }) => {
            surfaceEffects.push(content);
            return { content };
          },
        },
      };
    if (options?.agentId !== choiceAgentId) return originalBuildToolSet(permissions, options);
    return {
      package_version: {
        description: 'Read the installed NestJS version from package.json',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        execute: () => {
          toolEffects += 1;
          const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../../../package.json'), 'utf8'));
          return `@nestjs/core ${pkg.dependencies['@nestjs/core']}`;
        },
      },
      package_name: {
        description: 'Read the workspace package name from package.json',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        execute: () => {
          toolEffects += 1;
          const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../../../package.json'), 'utf8'));
          return pkg.name;
        },
      },
    };
  };

  // Expose mock control endpoints
  const httpAdapter = app.getHttpAdapter();
  httpAdapter.post('/__e2e/surface-system-two', async (req: any, res: any) => {
    surfaceRequests.length = 0;
    surfaceEffects.length = 0;
    surfaceQueue.splice(0, surfaceQueue.length, ...req.body.outputs);
    res.code(200).send({ ok: true });
  });
  httpAdapter.get('/__e2e/surface-system-two', async (_req: any, res: any) => {
    res.code(200).send({ requests: surfaceRequests, effects: surfaceEffects, remaining: surfaceQueue });
  });
  httpAdapter.post('/__e2e/fixtures', async (req: any, res: any) => {
    const body = JSON.stringify(req.body ?? {});
    const { agentName, fixture } = JSON.parse(body);
    mockAi.registerFixture(agentName, fixture);
    res.code(200);
    res.send('ok');
  });
  httpAdapter.post('/__e2e/fixtures/clear', async (_req: any, res: any) => {
    mockAi.clearFixtures();
    choiceRequests.length = 0;
    choiceQueue.length = 0;
    toolEffects = 0;
    return clearConversationState(app)
      .then(() => {
        res.code(200);
        res.send('ok');
      })
      .catch((error) => {
        res.code(500);
        res.send(error instanceof Error ? error.message : String(error));
      });
  });
  httpAdapter.post('/__e2e/choice', async (req: any, res: any) => {
    const body = req.body as { choices: string[] };
    choiceRequests.length = 0;
    choiceQueue.splice(0, choiceQueue.length, ...body.choices);
    toolEffects = 0;
    res.code(200).send('ok');
  });
  httpAdapter.get('/__e2e/choice', async (_req: any, res: any) => {
    res.code(200).send({ requests: choiceRequests, toolEffects, remaining: choiceQueue });
  });

  await app.init();
  // Production invokes post-listen seeds through the bootstrap orchestrator.
  // This isolated server bypasses that orchestrator (ToolBootstrapService is a
  // no-op), so publish and register the DotAgents packs in an isolated agents
  // home before the fixtures reference their tool definitions.
  process.env.LILKA_AGENTS_HOME = mkdtempSync(join(tmpdir(), 'lilka-chat-e2e-agents-'));
  await app.get(DotAgentsScriptToolsSeed).runBootstrap();
  await app.get(DotAgentsToolLoaderService).loadUserScriptTools();
  const persistedProject = options.databasePath ? (await app.get(DataSource).getRepository('ProjectEntity').find())[0] : null;
  if (persistedProject) {
    await app.listen(0, '127.0.0.1');
    const originalClose = app.close.bind(app);
    app.close = async () => {
      globalThis.fetch = originalFetch;
      await originalClose();
    };
    const address = app.getHttpServer().address() as { port: number };
    return { app, baseUrl: `http://127.0.0.1:${address.port}`, mockAi };
  }
  const defaultProject =
    persistedProject ??
    (await app.get(DataSource).getRepository('ProjectEntity').save({ name: 'Default project', description: 'Chat e2e default project' }));
  const accountId = randomUUID();
  const dataSource = app.get(DataSource);
  const settings = await app.get(GetOrCreateDefaultUserSettingsUseCase).execute();
  // Default agents are not seeded by the product anymore; the chat fixtures still
  // exercise a general assistant, so create it only inside the e2e app.
  if (!(await app.get(QueryAgentsUseCase).execute()).some((agent) => agent.name === 'Assistente Geral')) {
    await app.get(CreateAgentUseCase).execute(
      {
        name: 'Assistente Geral',
        description: 'Primary project assistant used by the chat e2e fixtures.',
        temperature: 0.7,
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
        toolExecutionMode: ToolExecutionMode.SYNC,
      },
      { nativeIdentityMigration: true },
    );
  }
  await configureDefaultAgentModel(app, options);
  const project = (await app.get(DataSource).getRepository('ProjectEntity').find())[0];
  const provider = await app.get(CreateProviderUseCase).execute({ name: 'typesafe', apiKey: 'e2e-key', baseUrl: 'https://e2e-typesafe.local' });
  const model = await app
    .get(CreateModelUseCase)
    .execute({ providerId: provider.id, name: 'jev-latest', interactionKind: 'choice', supportsTools: true, supportsStreaming: false });
  const choiceAgent = await app.get(CreateAgentUseCase).execute({
    name: 'Jev E2E Agent',
    description: 'Deterministic choice E2E agent',
    modelId: model.id,
    systemPrompt: 'Use package evidence and return the exact Tool result.',
    defaultResponses: [{ id: 'a33fd196-2d2f-4d73-81c0-4c1fdb905743', label: 'Need details', text: 'Preciso de mais detalhes.' }],
  });
  choiceAgentId = choiceAgent.id;
  await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: choiceAgent.id });
  const surfaceGenerativeModel = await app
    .get(CreateModelUseCase)
    .execute({ providerId: provider.id, name: 'action-surface-s2-fixture', interactionKind: 'generative', supportsTools: false, supportsStreaming: true });
  const surfaceAgent = await app.get(CreateAgentUseCase).execute({
    name: 'Action Surface S2 E2E Agent',
    modelId: surfaceGenerativeModel.id,
    systemPrompt: 'Use the Action Surface to echo content.',
    actionSurface: { maxActions: 8, maxSteps: 8, providerTimeoutMs: 1000, enabledProviders: ['tools'] },
  });
  surfaceAgentId = surfaceAgent.id;
  await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: surfaceAgent.id });
  const delegatedAgent = await app.get(CreateAgentUseCase).execute({
    name: 'Action Surface S1 Delegated E2E Agent',
    modelId: model.id,
    systemPrompt: 'Choose actions and delegate generated content.',
    actionSurface: { maxActions: 8, maxSteps: 8, providerTimeoutMs: 1000, enabledProviders: ['tools'] },
  });
  delegatedAgentId = delegatedAgent.id;
  await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: delegatedAgent.id });
  const acpProvider = await app
    .get(DataSource)
    .getRepository('AcpProviderEntity')
    .save({
      name: 'E2E ACP stub',
      command: process.execPath,
      args: [resolve(__dirname, '../fixtures/acp-stub-agent.mjs')],
    });
  const acpAgent = await app.get(CreateAgentUseCase).execute({
    name: 'ACP E2E Agent',
    description: 'Normal chat ACP transport fixture',
    type: AgentType.ACP,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
    acpProviderId: acpProvider.id,
    systemPrompt: 'Answer through the ACP stream.',
  });
  await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: acpAgent.id });
  const generativeModel = await app
    .get(DataSource)
    .getRepository('ModelEntity')
    .findOneByOrFail({
      name: options.realProvider ? 'qwen/qwen3-4b' : 'e2e-mock-model',
    });
  const advisor = await app.get(CreateAgentUseCase).execute({
    name: 'Research E2E Advisor',
    description: 'Inspector delegation fixture',
    modelId: generativeModel.id,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
  });
  const tool = await app
    .get(DataSource)
    .getRepository('ToolEntity')
    .save({
      name: 'file_read',
      description: 'Inspector authorized Tool fixture',
      source: 'e2e',
      parametersSchema: { type: 'object', properties: {} },
      kind: 'builtin',
    });
  const inspectorAgent = await app.get(CreateAgentUseCase).execute({
    name: 'Inspector E2E Agent',
    description: 'Choice runtime inspector fixture',
    modelId: model.id,
    executionSequence: [
      { type: 'model', id: model.id },
      { type: 'model', id: generativeModel.id },
    ],
    defaultResponses: [{ id: '739d080e-9c6e-4479-9eb6-6de9492d6a99', label: 'Need details', text: 'Please provide more details.' }],
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
    toolCallPermissions: [
      { kind: ToolCallPermissionKind.TOOL, toolId: tool.id },
      { kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: advisor.id },
    ],
  });
  await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: inspectorAgent.id });
  await app.listen(0, '127.0.0.1');
  await dataSource.getRepository('UserSettingsEntity').update(settings.id, { activeAccountId: accountId });
  await dataSource.getRepository('ProjectEntity').update(defaultProject.id, { ownerId: settings.id });
  const originalClose = app.close.bind(app);
  app.close = async () => {
    globalThis.fetch = originalFetch;
    await originalClose();
  };
  const address = app.getHttpServer().address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return { app, baseUrl, mockAi };
}

async function clearConversationState(app: INestApplication): Promise<void> {
  const dataSource = app.get(DataSource);
  await dataSource.createQueryBuilder().delete().from(ConversationGenerationRunEntity).execute();
  await dataSource.createQueryBuilder().delete().from(ConversationCompactionEntity).execute();
  await dataSource.createQueryBuilder().delete().from(MessageEntity).execute();
  await dataSource.createQueryBuilder().delete().from(ConversationEntity).execute();
}

async function configureDefaultAgentModel(app: INestApplication, options: { realProvider?: boolean }): Promise<void> {
  const fixture = modelFixture(options);
  const provider = await app.get(CreateProviderUseCase).execute(fixture.provider);
  const model = await app.get(CreateModelUseCase).execute({
    providerId: provider.id,
    name: fixture.modelName,
    supportsStreaming: true,
    supportsTools: true,
  });
  const agents = await app.get(QueryAgentsUseCase).execute();
  const defaultAgent = agents.find((agent) => agent.name === 'Assistente Geral') ?? agents[0];
  if (defaultAgent) {
    await app.get(UpdateAgentUseCase).execute(defaultAgent.id, { executionSequence: [{ type: 'model', id: model.id }] });
    const db = app.get(DataSource);
    const project = (await db.getRepository('ProjectEntity').find())[0];
    await db.getRepository('ProjectEntity').update(project.id, {
      localFolderPath: mkdtempSync(join(tmpdir(), 'lilka-chat-e2e-')),
    });
    await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: defaultAgent.id });
  }
}

function modelFixture(options: { realProvider?: boolean }) {
  return options.realProvider
    ? { provider: { name: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1' }, modelName: 'qwen/qwen3-4b' }
    : { provider: { name: 'e2e-mock-provider', baseUrl: 'http://mock.local' }, modelName: 'e2e-mock-model' };
}
