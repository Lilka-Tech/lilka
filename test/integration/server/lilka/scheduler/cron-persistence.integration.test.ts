import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { Injectable } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { createTRPCClient, httpLink } from '@trpc/client';
import { PARAMS_PROVIDER_TOKEN } from 'nestjs-pino';
import { AppRouterHost } from 'nestjs-trpc';
import type { AppRouter } from '@/client/lilka/trpc/server';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { LilkaBootstrapOrchestrator } from '@/server/lilka/bootstrap/lilka-bootstrap.orchestrator';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { TriggerRuntimeRegistrationAdapter } from '@/server/lilka/triggers/outbound/adapters/trigger-runtime-registration.adapter';
import { DesktopTrpcContext } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { installHttpOwnership } from '@/server/shared/helpers/http/install-http-ownership';
import { attachLocalSubscriptions } from '@/server/shared/helpers/http/local-subscriptions';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { createTempWorkspace, overrideProcessEnv } from '../../../../harnesses/temp-workspace';

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap(): Promise<void> {}
  async runBootstrap(): Promise<void> {}
  async runPostListenBootstrap(): Promise<void> {}
  async seed(): Promise<void> {}
  async seedPermissions(): Promise<void> {}
  async whenModelsSynced(): Promise<void> {}
}

class DeterministicAiStub extends AiContract {
  async *generateStream(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    yield { type: 'text-delta', text: 'Synthetic restart QA response' };
    yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 4, outputTokens: 4, totalTokens: 8 } };
    return {
      text: 'Synthetic restart QA response',
      streamParts: [{ type: 'text-delta', text: 'Synthetic restart QA response' }],
      usage: { inputTokens: 4, outputTokens: 4, totalTokens: 8 },
      finishReason: 'stop',
    };
  }

  async generateConversationTitle(): Promise<string> {
    return 'Persisted scheduler QA';
  }
}

async function bootAppInstance() {
  const { AppModule } = await import('@/server/lilka/app.module.js');
  const builder = Test.createTestingModule({ imports: [AppModule] });
  builder.overrideProvider(PARAMS_PROVIDER_TOKEN).useValue({
    pinoHttp: { level: 'silent', autoLogging: false, quietReqLogger: true },
  });
  builder.overrideProvider(AiContract).useValue(new DeterministicAiStub());
  for (const seedToken of [ProvidersSeed, ModelPreferenceSeed, ToolBootstrapService, WorkspaceToolsPermissionsSeed]) {
    builder.overrideProvider(seedToken).useClass(NoOpSeed);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ logger: false }), { logger: false });
  const fastify = app.getHttpAdapter().getInstance();
  installHttpOwnership(fastify);
  await app.init();
  const subscriptions = attachLocalSubscriptions(app.getHttpServer(), app.get(AppRouterHost).appRouter, () => app.get(DesktopTrpcContext).create());
  fastify.addHook('preClose', async () => subscriptions.close());
  await app.listen(0, '127.0.0.1');
  const orchestrator = moduleRef.get(LilkaBootstrapOrchestrator, { strict: false });
  await orchestrator?.whenDeferredBootstrapComplete();
  const address = app.getHttpServer().address() as { port: number };
  const trpcClient = createTRPCClient<AppRouter>({
    links: [httpLink({ url: `http://127.0.0.1:${address.port}/trpc` })],
  });
  return {
    app,
    trpcClient,
    async close() {
      await orchestrator?.whenDeferredBootstrapComplete().catch(() => undefined);
      await subscriptions.close().catch(() => undefined);
      await app.close();
    },
  };
}

test('restores a persisted one-shot after restart and does not redispatch its consumed claim', async () => {
  const workspace = createTempWorkspace('lilka-cron-persistence-', { dotAgents: true });
  const dataDir = workspace.mkdir('data');
  const databasePath = workspace.path('data', 'persist.sqlite');
  const restoreEnv = overrideProcessEnv({
    LILKA_DATA_DIR: dataDir,
    LILKA_DATABASE_PATH: databasePath,
    LILKA_AGENTS_HOME: workspace.dotAgentsDir,
    LILKA_MEMORY_USER_ROOT: workspace.mkdir('memory/users'),
    LILKA_MEMORY_PROJECT_ROOT: workspace.mkdir('memory/projects'),
    LILKA_LOG_LEVEL: 'silent',
    LILKA_COMPACT_LOGS: 'true',
  });

  let instance: Awaited<ReturnType<typeof bootAppInstance>> | undefined;
  try {
    instance = await bootAppInstance();
    const projectWorkspace = workspace.mkdir('workspace');
    const project = await instance.trpcClient.projectRouter.createProject.mutate({
      name: 'Persisted schedule QA',
      localFolderPath: projectWorkspace,
    });
    const provider = await instance.app.get(CreateProviderUseCase).execute({
      name: 'persisted-schedule-provider',
      baseUrl: 'http://127.0.0.1:1/v1',
      apiKey: 'fixture-key',
    });
    const model = await instance.app.get(CreateModelUseCase).execute({
      providerId: provider.id,
      name: 'persisted-schedule-model',
    });
    const agent = await instance.app.get(CreateAgentUseCase).execute({
      name: 'Persisted QA agent',
      description: 'Scheduler restart fixture agent',
      systemPrompt: 'Resume scheduled work.',
      modelId: model.id,
      scopeProjectId: project.id,
    });
    const conversation = await instance.trpcClient.conversationRouter.createConversation.mutate({
      title: 'Persisted scheduler QA',
      kind: 'agent',
      targetId: agent.id,
      projectId: project.id,
    });
    const trigger = await instance.trpcClient.triggerRouter.createTrigger.mutate({
      projectId: project.id,
      type: 'cron',
      name: 'Persisted one shot',
      cronExpression: '* * * * *',
      timezone: 'UTC',
      scheduledAt: new Date(Date.now() + 2500).toISOString(),
      runOnce: true,
      conversationId: conversation.id,
      agentId: agent.id,
      resumePrompt: 'Synthetic restart QA',
    });
    await instance.close();
    instance = undefined;

    await new Promise((resolve) => setTimeout(resolve, 2600));
    instance = await bootAppInstance();
    await instance.app.get(TriggerRuntimeRegistrationAdapter).syncRuntime();

    let observed: any;
    const until = Date.now() + 5000;
    do {
      const triggers = await instance.trpcClient.triggerRouter.queryTriggers.query({ projectId: project.id });
      observed = triggers.find((item: any) => item.id === trigger.id);
      if (observed?.scheduler?.lastRunId) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < until);

    expect(observed.scheduler.lastRunId).toBeTruthy();
    expect(observed.isActive).toBe(false);
    const last = observed.scheduler.lastAttemptAt;
    await instance.close();
    instance = undefined;

    instance = await bootAppInstance();
    await instance.app.get(TriggerRuntimeRegistrationAdapter).syncRuntime();
    await new Promise((resolve) => setTimeout(resolve, 150));
    const triggersAfter = await instance.trpcClient.triggerRouter.queryTriggers.query({ projectId: project.id });
    const after = triggersAfter.find((item: any) => item.id === trigger.id);
    expect(after.scheduler.lastAttemptAt).toBe(last);
    expect(after.scheduler.registered).toBe(false);
  } finally {
    await instance?.close();
    restoreEnv();
    workspace.cleanup();
  }
}, 45_000);
