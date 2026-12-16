import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test, type TestingModule } from '@nestjs/testing';
import { createTRPCClient, httpLink, type TRPCClient } from '@trpc/client';
import { PARAMS_PROVIDER_TOKEN } from 'nestjs-pino';
import { AppRouterHost } from 'nestjs-trpc';
import { DataSource, type DataSourceOptions } from 'typeorm';
import type { AppRouter } from '@/client/lilka/trpc/server';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { LilkaBootstrapOrchestrator } from '@/server/lilka/bootstrap/lilka-bootstrap.orchestrator';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ModelCreatePayload } from '@/server/lilka/models/domain/repositories/models.repository';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import type { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import type { ProviderCreateData } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { DesktopTrpcContext } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import type { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import type { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { installHttpOwnership } from '@/server/shared/helpers/http/install-http-ownership';
import { attachLocalSubscriptions } from '@/server/shared/helpers/http/local-subscriptions';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { type ModelScenario, startModelFixture } from '../fixtures/model-http';
import { createLilkaSqliteDataSource, LILKA_SQLITE_ENTITIES } from '../shared/lilka-sqlite-test-db';
import { createTempWorkspace, overrideProcessEnv, type TempWorkspace } from './temp-workspace';

export type ModelFixtureHandle = Awaited<ReturnType<typeof startModelFixture>>;

export interface LilkaDbHarnessOptions {
  /** Store SQLite in an isolated temporary directory instead of `:memory:`. */
  fileBacked?: boolean;
  /** Override the TypeORM entity list (defaults to `LILKA_SQLITE_ENTITIES`). */
  entities?: DataSourceOptions['entities'];
  /** Optional prefix for the temp directory when `fileBacked: true`. */
  prefix?: string;
}

export interface LilkaDbHarness extends AsyncDisposable {
  readonly dataSource: DataSource;
  readonly databasePath: string;
  readonly workspace: TempWorkspace | null;
  reset(): Promise<void>;
  close(): Promise<void>;
}

export interface LilkaAppHarnessOptions {
  /** Replace slow/networked startup seeds with fast no-ops. */
  skipSeeds?: boolean;
  /** Start a loopback OpenAI-compatible model HTTP fixture (`true` for default scenario, or pass a custom `ModelScenario`). */
  withModelFixture?: boolean | ModelScenario;
  /** Bind Fastify on `127.0.0.1:0` and construct `trpcClient` (defaults to `true`). */
  listen?: boolean;
  /** Optional prefix for the isolated temporary data directory. */
  prefix?: string;
  /** Optional caller-managed data directory (useful for restart persistence tests). */
  dataDir?: string;
  /** Optional caller-managed SQLite file path (useful for restart persistence tests). */
  databasePath?: string;
  /** Optional in-process AI SDK `LanguageModelV3` returned by `AiPort.getModelInstanceAsync`. */
  nativeModel?: unknown;
}

export interface SeedProviderAndModelInput {
  provider?: Partial<ProviderCreateData>;
  model?: Partial<Omit<ModelCreatePayload, 'providerId'>>;
}

export interface SeedProjectInput {
  name?: string;
  description?: string;
  localFolderPath?: string | null;
  recordingsTtlDays?: number | null;
  actorId?: string | null;
}

export interface SeedAgentInput {
  name?: string;
  description?: string;
  systemPrompt?: string | null;
  type?: AgentType;
  scopeType?: AgentScopeType;
  scopeProjectId?: string | null;
  modelId?: string | null;
  executionSequence?: ExecutionBackendEntry[];
  temperature?: number | null;
}

export interface LilkaAppHarnessBase extends AsyncDisposable {
  readonly app: NestFastifyApplication;
  readonly moduleRef: TestingModule;
  readonly dataSource: DataSource;
  readonly workspace: TempWorkspace;
  seedProviderAndModel(input?: SeedProviderAndModelInput): Promise<{ provider: ProviderEntity; model: ModelEntity }>;
  seedProject(input?: SeedProjectInput): Promise<ProjectEntity>;
  seedAgent(input?: SeedAgentInput): Promise<AgentEntity>;
  resetDatabase(): Promise<void>;
  close(): Promise<void>;
}

export type LilkaAppHarness<TListen extends boolean = true, TWithModelFixture extends boolean | ModelScenario = false> = LilkaAppHarnessBase &
  (TListen extends false
    ? {
        readonly baseUrl: null;
        readonly trpcUrl: null;
        readonly trpcClient: null;
      }
    : {
        readonly baseUrl: string;
        readonly trpcUrl: string;
        readonly trpcClient: TRPCClient<AppRouter>;
      }) &
  (TWithModelFixture extends false ? { readonly modelFixture: null } : { readonly modelFixture: ModelFixtureHandle });

const DIAGNOSTIC_DELETE_ORDER = ['trace_event_entity', 'execution_model_call_entity', 'execution_trace_entity'] as const;

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap(): Promise<void> {}
  async runBootstrap(): Promise<void> {}
  async runPostListenBootstrap(): Promise<void> {}
  async seed(): Promise<void> {}
  async seedPermissions(): Promise<void> {}
  async whenModelsSynced(): Promise<void> {}
}

function quoteSqliteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function createDefaultModelFixtureScenario(): ModelScenario {
  return {
    id: 'lilka-harness-default',
    model: 'fixture-model',
    turns: [
      {
        id: 'turn-1',
        expect: {
          model: 'fixture-model',
          validate: () => undefined,
        },
        chunks: [{ text: 'fixture-ok' }],
        finishReason: 'stop',
      },
    ],
  };
}

/**
 * Deletes rows across every registered TypeORM entity table inside a single
 * SQLite connection with `PRAGMA foreign_keys = OFF/ON`, ordering diagnostic
 * child tables ahead of owners so diagnostic storage budget triggers remain happy.
 */
export async function resetSqliteDataSource(dataSource: DataSource): Promise<void> {
  if (!dataSource.isInitialized) return;
  const uniqueTables = new Set<string>();
  for (const metadata of dataSource.entityMetadatas) {
    if (metadata.tableType === 'regular' || metadata.tableType === 'junction') {
      uniqueTables.add(metadata.tableName);
    }
  }
  const orderedTables = [...uniqueTables].sort((left, right) => {
    const leftPriority = DIAGNOSTIC_DELETE_ORDER.indexOf(left as (typeof DIAGNOSTIC_DELETE_ORDER)[number]);
    const rightPriority = DIAGNOSTIC_DELETE_ORDER.indexOf(right as (typeof DIAGNOSTIC_DELETE_ORDER)[number]);
    if (leftPriority !== -1 || rightPriority !== -1) {
      if (leftPriority === -1) return 1;
      if (rightPriority === -1) return -1;
      return leftPriority - rightPriority;
    }
    return left.localeCompare(right);
  });

  const queryRunner = dataSource.createQueryRunner();
  await queryRunner.connect();
  try {
    await queryRunner.query('PRAGMA foreign_keys = OFF');
    try {
      for (const tableName of orderedTables) {
        await queryRunner.query(`DELETE FROM ${quoteSqliteIdentifier(tableName)}`);
      }
      const hasSequence = (await queryRunner.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")) as Array<{
        name: string;
      }>;
      if (hasSequence.length > 0) {
        await queryRunner.query('DELETE FROM sqlite_sequence');
      }
    } finally {
      await queryRunner.query('PRAGMA foreign_keys = ON');
    }
  } finally {
    await queryRunner.release();
  }
}

/**
 * Initializes an isolated SQLite TypeORM `DataSource` (in-memory or file-backed
 * in a temporary workspace) with deterministic `reset()` and `close()`.
 */
export async function createLilkaDbHarness(options: LilkaDbHarnessOptions = {}): Promise<LilkaDbHarness> {
  const workspace = options.fileBacked ? createTempWorkspace(options.prefix ?? 'lilka-db-') : null;
  const databasePath = workspace ? workspace.path('lilka.db') : ':memory:';

  let dataSource: DataSource;
  if (!options.fileBacked && !options.entities) {
    dataSource = createLilkaSqliteDataSource();
  } else {
    dataSource = new DataSource({
      type: 'sqlite',
      database: databasePath,
      entities: options.entities ?? [LILKA_SQLITE_ENTITIES],
      synchronize: true,
      ...(options.fileBacked ? { enableWAL: true, busyTimeout: 5_000 } : {}),
    });
  }

  try {
    await dataSource.initialize();
  } catch (error) {
    if (dataSource.isInitialized) await dataSource.destroy();
    workspace?.cleanup();
    throw error;
  }

  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    try {
      if (dataSource.isInitialized) {
        await dataSource.destroy();
      }
    } finally {
      workspace?.cleanup();
    }
  };

  return {
    dataSource,
    databasePath,
    workspace,
    reset: () => resetSqliteDataSource(dataSource),
    close,
    [Symbol.asyncDispose]: close,
  };
}

export async function createLilkaAppHarness<TListen extends boolean = true, TWithModelFixture extends boolean | ModelScenario = false>(
  options?: Omit<LilkaAppHarnessOptions, 'listen' | 'withModelFixture'> & {
    listen?: TListen;
    withModelFixture?: TWithModelFixture;
  },
): Promise<LilkaAppHarness<TListen, TWithModelFixture>>;

export async function createLilkaAppHarness(options: LilkaAppHarnessOptions = {}): Promise<LilkaAppHarness<boolean, boolean | ModelScenario>> {
  const shouldListen = options.listen !== false;
  const workspace = createTempWorkspace(options.prefix ?? 'lilka-app-', { dotAgents: true });
  const dataDir = options.dataDir ?? workspace.mkdir('data');
  const databasePath = options.databasePath ?? workspace.path('data', 'lilka.db');
  const memoryUserRoot = workspace.mkdir('memory/users');
  const memoryProjectRoot = workspace.mkdir('memory/projects');

  const restoreEnv = overrideProcessEnv({
    LILKA_DATA_DIR: dataDir,
    LILKA_DATABASE_PATH: databasePath,
    LILKA_AGENTS_HOME: workspace.dotAgentsDir,
    LILKA_MEMORY_USER_ROOT: memoryUserRoot,
    LILKA_MEMORY_PROJECT_ROOT: memoryProjectRoot,
    LILKA_LOG_LEVEL: 'silent',
    LILKA_COMPACT_LOGS: 'true',
  });

  let modelFixture: ModelFixtureHandle | null = null;
  let app: NestFastifyApplication | null = null;
  let subscriptions: ReturnType<typeof attachLocalSubscriptions> | null = null;

  const cleanupOnFailure = async () => {
    await subscriptions?.close().catch(() => undefined);
    await modelFixture?.close().catch(() => undefined);
    await app?.close().catch(() => undefined);
    restoreEnv();
    workspace.cleanup();
  };

  try {
    if (options.withModelFixture) {
      const scenario = options.withModelFixture === true ? createDefaultModelFixtureScenario() : options.withModelFixture;
      modelFixture = await startModelFixture({ scenario });
    }

    const { AppModule } = await import('@/server/lilka/app.module.js');
    const builder = Test.createTestingModule({
      imports: [AppModule],
    });

    // Guarantee silent logging even when AppModule was imported earlier in the same process.
    builder.overrideProvider(PARAMS_PROVIDER_TOKEN).useValue({
      pinoHttp: {
        level: 'silent',
        autoLogging: false,
        quietReqLogger: true,
      },
    });

    if (options.nativeModel) {
      builder.overrideProvider(AiPort).useValue({ getModelInstanceAsync: async () => options.nativeModel });
    }

    if (options.skipSeeds) {
      for (const seedToken of [ProvidersSeed, ModelPreferenceSeed, ToolBootstrapService, WorkspaceToolsPermissionsSeed]) {
        builder.overrideProvider(seedToken).useClass(NoOpSeed);
      }
    }

    const moduleRef = await builder.compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ logger: false }), {
      logger: false,
    });
    const fastify = app.getHttpAdapter().getInstance();
    installHttpOwnership(fastify);
    await app.init();

    subscriptions = attachLocalSubscriptions(app.getHttpServer(), app.get(AppRouterHost).appRouter, () => app!.get(DesktopTrpcContext).create());
    fastify.addHook('preClose', async () => subscriptions?.close());

    let baseUrl: string | null = null;
    let trpcUrl: string | null = null;
    let trpcClient: TRPCClient<AppRouter> | null = null;

    if (shouldListen) {
      await app.listen(0, '127.0.0.1');
      const orchestrator = moduleRef.get(LilkaBootstrapOrchestrator, { strict: false });
      await orchestrator?.whenDeferredBootstrapComplete();
      const address = app.getHttpServer().address();
      if (!address || typeof address === 'string') {
        throw new Error('Failed to resolve bound loopback port for Lilka test app');
      }
      baseUrl = `http://127.0.0.1:${address.port}`;
      trpcUrl = `${baseUrl}/trpc`;
      trpcClient = createTRPCClient<AppRouter>({
        links: [httpLink({ url: trpcUrl })],
      });
    }

    const dataSource = moduleRef.get(DataSource);
    let seedSequence = 0;
    const nextSeedId = () => {
      seedSequence += 1;
      return seedSequence;
    };

    const seedProviderAndModel = async (input: SeedProviderAndModelInput = {}): Promise<{ provider: ProviderEntity; model: ModelEntity }> => {
      const seq = nextSeedId();
      const createProvider = moduleRef.get(CreateProviderUseCase, { strict: false });
      const createModel = moduleRef.get(CreateModelUseCase, { strict: false });
      const provider = await createProvider.execute({
        name: input.provider?.name ?? `fixture-provider-${seq}`,
        baseUrl: input.provider?.baseUrl ?? modelFixture?.baseUrl ?? 'http://127.0.0.1:1/v1',
        apiKey: input.provider?.apiKey ?? modelFixture?.apiKey ?? 'fixture-api-key',
        ...(input.provider?.credentials !== undefined ? { credentials: input.provider.credentials } : {}),
        ...(input.provider?.authFields !== undefined ? { authFields: input.provider.authFields } : {}),
        ...(input.provider?.configurationRequired !== undefined ? { configurationRequired: input.provider.configurationRequired } : {}),
        ...(input.provider?.billingMode !== undefined ? { billingMode: input.provider.billingMode } : {}),
      });
      const model = await createModel.execute({
        providerId: provider.id,
        name: input.model?.name ?? `fixture-model-${seq}`,
        supportsTools: input.model?.supportsTools ?? true,
        supportsStreaming: input.model?.supportsStreaming ?? true,
        contextWindow: input.model?.contextWindow ?? 128_000,
        ...(input.model?.interactionKind !== undefined ? { interactionKind: input.model.interactionKind } : {}),
        ...(input.model?.inputModalities !== undefined ? { inputModalities: input.model.inputModalities } : {}),
        ...(input.model?.outputModalities !== undefined ? { outputModalities: input.model.outputModalities } : {}),
        ...(input.model?.openRouterId !== undefined ? { openRouterId: input.model.openRouterId } : {}),
        ...(input.model?.executionSequence !== undefined ? { executionSequence: input.model.executionSequence } : {}),
        ...(input.model?.routerConfig !== undefined ? { routerConfig: input.model.routerConfig } : {}),
      });
      return { provider, model };
    };

    const seedProject = async (input: SeedProjectInput = {}): Promise<ProjectEntity> => {
      const seq = nextSeedId();
      const createProject = moduleRef.get(CreateProjectUseCase, { strict: false });
      const folderPath = input.localFolderPath !== undefined ? input.localFolderPath : workspace.mkdir(`projects/project-${seq}`);
      const [project, error] = await createProject.execute(
        {
          name: input.name ?? `Test Project ${seq}`,
          description: input.description,
          localFolderPath: folderPath,
          recordingsTtlDays: input.recordingsTtlDays,
        },
        input.actorId,
      );
      if (error || !project) {
        throw error ?? new Error('Failed to seed project');
      }
      return project;
    };

    const seedAgent = async (input: SeedAgentInput = {}): Promise<AgentEntity> => {
      const seq = nextSeedId();
      const createAgent = moduleRef.get(CreateAgentUseCase, { strict: false });
      return createAgent.execute({
        name: input.name ?? `Test Agent ${seq}`,
        description: input.description ?? 'Seeded test agent',
        systemPrompt: input.systemPrompt ?? 'You are a deterministic test agent.',
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.scopeType !== undefined ? { scopeType: input.scopeType } : {}),
        ...(input.scopeProjectId !== undefined ? { scopeProjectId: input.scopeProjectId as UUID | null } : {}),
        ...(input.modelId !== undefined ? { modelId: input.modelId } : {}),
        ...(input.executionSequence !== undefined ? { executionSequence: input.executionSequence } : {}),
        ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
      });
    };

    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      const errors: unknown[] = [];
      try {
        const orchestrator = moduleRef.get(LilkaBootstrapOrchestrator, { strict: false });
        await orchestrator?.whenDeferredBootstrapComplete().catch(() => undefined);
      } catch (error) {
        errors.push(error);
      }
      try {
        await subscriptions?.close();
      } catch (error) {
        errors.push(error);
      }
      try {
        await modelFixture?.close();
      } catch (error) {
        errors.push(error);
      }
      try {
        await app?.close();
      } catch (error) {
        errors.push(error);
      } finally {
        restoreEnv();
        workspace.cleanup();
      }
      if (errors.length === 1) throw errors[0];
      if (errors.length > 1) throw new AggregateError(errors, 'Errors while closing LilkaAppHarness');
    };

    return {
      app,
      moduleRef,
      dataSource,
      baseUrl,
      trpcUrl,
      trpcClient,
      workspace,
      modelFixture,
      seedProviderAndModel,
      seedProject,
      seedAgent,
      resetDatabase: () => resetSqliteDataSource(dataSource),
      close,
      [Symbol.asyncDispose]: close,
    } as LilkaAppHarness<boolean, boolean | ModelScenario>;
  } catch (error) {
    await cleanupOnFailure();
    throw error;
  }
}
