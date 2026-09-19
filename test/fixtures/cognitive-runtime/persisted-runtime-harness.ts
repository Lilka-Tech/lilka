import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type INestApplication, Injectable } from '@nestjs/common';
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
import type { RuntimeStateSnapshot } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { DatabaseModule } from '@/server/lilka/database/database.module';
import { HistoryCaptureCredentialService } from '@/server/lilka/memories/domain/services/history-capture-credential.service';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import type { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { RuntimeLivenessService } from '@/server/shared/modules/runtime/runtime-liveness.service';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { lilkaSqliteTypeOrmRoot } from '../../shared/lilka-sqlite-test-db';
import { type CognitiveHttpStub, installLocalJevTransport, type JevStubOptions, startJevHttpStub } from './jev-http-stub';

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
}

export type PersistedScenario = {
  strategy: ExecutionStrategy;
  agentId?: UUID;
  openContent?: boolean;
  noGenerativeModel?: boolean;
  captureFailure?: boolean;
  revokeDuringDecision?: boolean;
  decision?: Omit<JevStubOptions, 'choose'>;
};

function nextFixtureAction(state: RuntimeStateSnapshot): string {
  const summary = JSON.stringify(state.artifacts ?? []);
  if (summary.includes('fixture-effect-recorded') || summary.includes('Local model completed')) return 'DONE';
  return state.availableTools.length ? 'INVOKE_TOOL' : 'SYSTEM_2';
}

/** Full conversation use-case, real SDK/Jev adapters, repository config/readback and local tool effect. */
export async function createPersistedRuntimeHarness() {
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
    const db = app.get(DataSource);
    const provider = await app.get(CreateProviderUseCase).execute({
      name: ProviderName.LMSTUDIO,
      baseUrl: `${stub.url}/v1`,
      apiKey: 'local-fixture-key',
    });
    const model = await app.get(CreateModelUseCase).execute({
      providerId: provider.id,
      name: 'local-generative-stub',
      supportsStreaming: true,
      supportsTools: true,
    });
    const decision = await db.getRepository(DecisionModelEntity).save({
      name: 'Local Jev protocol fixture',
      backendKind: DecisionBackendKind.JEV,
      externalModelId: 'jev-offline',
      providerId: provider.id,
      supportsSpeculativeFanOut: true,
    });
    const closedChoices: Record<string, string> = { tool_choice: 'tool:record_status', 'arg:enabled': 'value:true', 'arg:count': 'value:2' };
    stub.options.choose = (id, question, request) => {
      if (id !== 'routing_action') return closedChoices[id] ?? question.options[0]?.id;
      const action = nextFixtureAction(request.state);
      return question.options.some((option) => option.id === action) ? action : question.options.find((option) => option.id === 'UNSUPPORTED')?.id;
    };
    return {
      app,
      db,
      stub,
      async run(scenario: PersistedScenario, abortSignal?: AbortSignal) {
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
        const agent = scenario.agentId
          ? await runningApp.get(UpdateAgentUseCase).execute(scenario.agentId, { executionStrategy: scenario.strategy })
          : await runningApp.get(CreateAgentUseCase).execute({
              name: `Offline ${scenario.strategy} ${crypto.randomUUID()}`,
              description: 'Local protocol fixture',
              systemPrompt: 'Complete the requested action using available tools.',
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
        const stream = runningApp.get(GenerateConversationStreamUseCase).execute({
          agentId: agent.id,
          userPrompt: scenario.openContent ? 'Write a report and record status.' : 'Record status.',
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
        const effect = await readFile(effectPath, 'utf8')
          .then(JSON.parse)
          .catch(() => null);
        return {
          storedAgent,
          assistant,
          messages,
          events,
          effect,
          toolEffects,
          conversationId,
          failure,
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
