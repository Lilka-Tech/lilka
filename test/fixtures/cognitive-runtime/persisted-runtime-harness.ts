import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type INestApplication, Injectable, type ModuleMetadata } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { jsonSchema } from 'ai';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { createCognitivePreset } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import type { CognitivePolicy } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import type { RuntimeStateSnapshot } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { DatabaseModule } from '@/server/lilka/database/database.module';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { HistoryCaptureCredentialService } from '@/server/lilka/memories/domain/services/history-capture-credential.service';
import { KnowledgeContextContract } from '@/server/lilka/messages/domain/contracts/knowledge-context.contract';
import { MemoryContextContract } from '@/server/lilka/messages/domain/contracts/memory-context.contract';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ProjectRuntimeContextPolicyService } from '@/server/lilka/system-behaviors/application/services/project-runtime-context-policy.service';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { CognitiveOperationUnsupportedError } from '@/server/shared/modules/ai/cognitive-operation-error';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { RuntimeLivenessService } from '@/server/shared/modules/runtime/runtime-liveness.service';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { lilkaSqliteTypeOrmRoot } from '../../shared/lilka-sqlite-test-db';
import { type CognitiveHttpStub, installLocalJevTransport, type JevStubOptions, startJevHttpStub } from './jev-http-stub';
import { applyCognitivePolicyToProjectBehaviors } from './project-runtime-behaviors';

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
  async runBootstrap() {}
  async runPostListenBootstrap() {}
}

export type PersistedScenario = {
  strategy: ExecutionStrategy;
  cognitivePreset?: boolean;
  customizePolicy?: (preset: CognitivePolicy) => CognitivePolicy;
  agentId?: UUID;
  openContent?: boolean;
  noGenerativeModel?: boolean;
  captureFailure?: boolean;
  revokeDuringDecision?: boolean;
  decision?: Omit<JevStubOptions, 'choose'>;
  userPrompt?: string;
  contextFailure?: 'memory' | 'knowledge';
};

export type PersistedRuntimeHarnessOptions = {
  /** Opt-in real local inference; Jev protocol fixtures remain independently isolated. */
  model?: { name: string; baseUrl: string };
  withProject?: boolean;
  /** Use real configured permissions and agent-tool declarations in composition integration tests. */
  nativeTools?: boolean;
  extraModules?: ModuleMetadata['imports'];
};

function nextFixtureAction(state: RuntimeStateSnapshot): string {
  const summary = JSON.stringify(state.artifacts ?? []);
  if (summary.includes('fixture-effect-recorded') || summary.includes('Local model completed')) return 'DONE';
  return state.availableTools.length ? 'INVOKE_TOOL' : 'SYSTEM_2';
}

/** Full conversation use-case, real SDK/Jev adapters, repository config/readback and local tool effect. */
export async function createPersistedRuntimeHarness(options: PersistedRuntimeHarnessOptions = {}) {
  const withProject = options.withProject ?? true;
  if (options.model && !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(options.model.baseUrl).hostname)) {
    throw new Error('Persisted runtime fixtures permit real inference only on loopback');
  }
  const directory = await mkdtemp(join(tmpdir(), 'lilka-jev-offline-'));
  const effectPath = join(directory, 'effect.json');
  let permitted = true;
  let openContent = false;
  let toolEffects = 0;
  let current: PersistedScenario | undefined;
  const stub: CognitiveHttpStub = startJevHttpStub();
  const restore = installLocalJevTransport(stub);
  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot(lilkaSqliteTypeOrmRoot()),
      TRPCModule.forRoot({}),
      GlobalModule,
      DatabaseModule,
      LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }),
      MessagesModule,
      ...(options.extraModules ?? []),
    ],
  });
  builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed);
  builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed);
  builder.overrideProvider(ToolBootstrapService).useClass(NoOpSeed);
  builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);
  // Desktop capture credentials and process heartbeat are peripheral to this in-process
  // conversation fixture. Disable their host-file lifecycle without changing caller env.
  builder.overrideProvider(HistoryCaptureCredentialService).useValue({ token: 'local-fixture-capture-token' });
  builder.overrideProvider(RuntimeLivenessService).useValue({
    acquireGeneration() {},
    releaseGeneration() {},
    snapshot: () => ({ activeGenerations: 0, eventLoopLagMs: 0 }),
  });
  // Only the available fixture tool is replaced. All orchestration, schema validation,
  // permission refresh, model resolution, generation and message persistence are real.
  if (!options.nativeTools)
    builder.overrideProvider(ToolSetBuilderContract).useValue({
      buildToolSet: async () =>
        permitted
          ? {
              record_status: {
                description: 'Persist a status record in the isolated test workspace',
                inputSchema: jsonSchema<Record<string, unknown>>({
                  type: 'object',
                  properties: {
                    enabled: { type: 'boolean' },
                    count: { type: 'integer', enum: [2, 3] },
                    ...(openContent ? { note: { type: 'string' } } : {}),
                  },
                  required: ['enabled', 'count', ...(openContent ? ['note'] : [])],
                  additionalProperties: false,
                }),
                execute: async (input: Record<string, unknown>) => {
                  toolEffects++;
                  await writeFile(effectPath, JSON.stringify(input));
                  return { status: 'fixture-effect-recorded', ...input };
                },
              },
            }
          : {},
    });
  let app: INestApplication | undefined;
  try {
    const moduleRef = await builder.compile();
    app = moduleRef.createNestApplication(new FastifyAdapter(), {
      logger: false,
    });
    await app.init();
    const runningApp = app;
    const memoryContext = runningApp.get(MemoryContextContract);
    const buildMemory = memoryContext.buildContext.bind(memoryContext);
    memoryContext.buildContext = async (input) => {
      if (current?.contextFailure === 'memory') throw new CognitiveOperationUnsupportedError('memory_selection', 'fixture_context_failure');
      return buildMemory(input);
    };
    const knowledgeContext = runningApp.get(KnowledgeContextContract);
    const prepareKnowledge = knowledgeContext.prepareContext.bind(knowledgeContext);
    knowledgeContext.prepareContext = async (input) => {
      if (current?.contextFailure === 'knowledge') throw new CognitiveOperationUnsupportedError('knowledge_selection', 'fixture_context_failure');
      return prepareKnowledge(input);
    };
    const db = app.get(DataSource);
    const project = withProject
      ? await db.getRepository(ProjectEntity).save({
          name: `Cognitive runtime ${crypto.randomUUID()}`,
          localFolderPath: directory,
          injectMemoryContext: false,
          harnessAdoptionStatus: 'declined',
          harnessSharingEnabled: false,
        })
      : undefined;
    const projectId = project ? UuidSchema.parse(project.id) : undefined;
    const provider = await app.get(CreateProviderUseCase).execute({
      name: ProviderName.LMSTUDIO,
      baseUrl: options.model?.baseUrl ?? `${stub.url}/v1`,
      apiKey: options.model ? '' : 'local-fixture-key',
    });
    const model = await app.get(CreateModelUseCase).execute({
      providerId: provider.id,
      name: options.model?.name ?? 'local-generative-stub',
      supportsStreaming: true,
      supportsTools: true,
    });
    const decisionProvider = options.model
      ? await db.getRepository(ProviderEntity).save({ name: 'typesafe-fixture', baseUrl: stub.url, apiKey: 'local-fixture-key' })
      : provider;
    const decision = await db.getRepository(DecisionModelEntity).save({
      name: 'Local Jev protocol fixture',
      backendKind: DecisionBackendKind.JEV,
      externalModelId: 'jev-offline',
      providerId: decisionProvider.id,
      supportsSpeculativeFanOut: true,
    });
    const closedChoices: Record<string, string> = { tool_choice: 'tool:record_status', 'arg:enabled': 'value:true', 'arg:count': 'value:2' };
    stub.options.choose = (id, question, request) => {
      if (id !== 'routing_action') return closedChoices[id] ?? Object.keys(question.criteria)[0];
      const action = nextFixtureAction(request.state);
      return Object.hasOwn(question.criteria, action) ? action : Object.keys(question.criteria).find((id) => id === 'UNSUPPORTED');
    };
    return {
      app,
      db,
      stub,
      model,
      projectId,
      decision,
      async run(scenario: PersistedScenario, abortSignal?: AbortSignal) {
        if (!projectId) throw new Error('Persisted runtime scenarios require withProject: true in v0 (project runtime behaviors).');
        current = scenario;
        permitted = true;
        openContent = Boolean(scenario.openContent);
        toolEffects = 0;
        stub.requests.length = 0;
        stub.modelRequests.length = 0;
        stub.authorizationHeaders.length = 0;
        Object.assign(stub.options, {
          confidence: 0.99,
          delayMs: 0,
          status: 200,
          malformed: false,
          ...scenario.decision,
        });
        stub.options.onRequest = async (request) => {
          if (current?.revokeDuringDecision) permitted = false;
          await current?.decision?.onRequest?.(request);
        };
        await rm(effectPath, { force: true });
        const preset = createCognitivePreset(scenario.strategy, {
          generationEngines: scenario.noGenerativeModel ? [] : [{ kind: 'model', id: model.id }],
          decisionEngine: { kind: 'decision', id: decision.id },
          decisionPolicy: { enabledDomains: ['tool_routing', 'tool_args_closed'], maxStaleRetries: 0, inlineTimeoutMs: 100 },
        });
        const cognitivePolicy = scenario.customizePolicy?.(preset) ?? preset;
        if (projectId) {
          await applyCognitivePolicyToProjectBehaviors(runningApp.get(SystemBehaviorService), projectId, cognitivePolicy);
        }
        const agent = scenario.agentId
          ? await runningApp.get(UpdateAgentUseCase).execute(scenario.agentId, { executionStrategy: scenario.strategy })
          : await runningApp.get(CreateAgentUseCase).execute({
              name: `Offline ${scenario.strategy} ${crypto.randomUUID()}`,
              description: 'Local protocol fixture',
              systemPrompt: 'Complete the requested action using available tools.',
              ...(projectId ? { scopeType: AgentScopeType.PROJECT, scopeProjectId: projectId } : {}),
              ...(scenario.noGenerativeModel ? {} : { modelId: model.id }),
              executionStrategy: scenario.strategy,
              decisionModelId: decision.id,
              decisionMode: DecisionMode.AUTHORITY,
              decisionPolicy: {
                enabledDomains: ['tool_routing', 'tool_args_closed'],
                preferSpeculativeFanOut: true,
                maxStaleRetries: 0,
                inlineTimeoutMs: 100,
              },
            });
        const storedAgent = await runningApp.get(QueryAgentByIdUseCase).execute(agent.id);
        const effectivePolicy = projectId ? await runningApp.get(ProjectRuntimeContextPolicyService).resolveEffectivePolicy(storedAgent, projectId) : null;
        const stream = runningApp.get(GenerateConversationStreamUseCase).execute({
          agentId: agent.id,
          projectId,
          userPrompt: scenario.userPrompt ?? (scenario.openContent ? 'Write a report and record status.' : 'Record status.'),
          abortSignal,
        });
        const events: MessageStreamChunk[] = [];
        let failure: unknown;
        try {
          let next = await stream.next();
          while (!next.done) {
            events.push(next.value);
            next = await stream.next();
          }
        } catch (error) {
          if (!scenario.captureFailure) throw error;
          failure = error;
        }
        const created = events.find((event) => event.type === 'conversation-created');
        if (!created || created.type !== 'conversation-created') throw new Error('Conversation creation event missing');
        const conversationId = created.conversationId;
        const messages = await db.getRepository(MessageEntity).find({ where: { conversationId }, order: { createdAt: 'ASC' } });
        const assistant = messages.find((message) => message.role === MessageRole.ASSISTANT);
        const trace = projectId ? await db.getRepository(ExecutionTraceEntity).findOneBy({ conversationId }) : null;
        const cognitiveEvents = trace
          ? await db.getRepository(TraceEventEntity).find({ where: { traceId: trace.id, type: 'cognitive.operation' }, order: { sequence: 'ASC' } })
          : [];
        const effect = await readFile(effectPath, 'utf8')
          .then(JSON.parse)
          .catch(() => null);
        return {
          storedAgent,
          effectivePolicy,
          assistant,
          messages,
          events,
          effect,
          toolEffects,
          conversationId,
          failure,
          trace,
          cognitiveEvents,
        };
      },
      async close() {
        restore();
        await app?.close();
        await stub.stop();
        await rm(directory, { recursive: true, force: true });
      },
    };
  } catch (error) {
    restore();
    await app?.close();
    await stub.stop();
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
