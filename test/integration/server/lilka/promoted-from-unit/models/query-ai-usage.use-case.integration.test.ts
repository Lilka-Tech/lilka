import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { QueryAiUsageUseCase } from '@/server/lilka/models/domain/use-cases/query-ai-usage.use-case';
import { AiUsageReportSchema } from '@/server/lilka/models/inbound/dtos/model.dto';

describe('QueryAiUsageUseCase', () => {
  it('aggregates persisted usage by provider and model', async () => {
    const useCase = new QueryAiUsageUseCase({
      query: async () => [
        {
          providerId: 'provider-openai',
          providerName: 'openai',
          modelId: 'model-gpt',
          modelName: 'gpt-5',
          providerKind: 'model',
          billingMode: 'metered',
          hookCall: 1,
          usage: JSON.stringify({
            inputTokens: 100,
            outputTokens: 25,
            totalTokens: 125,
            cachedInputTokens: 40,
            reasoningTokens: 5,
            costUsd: 0.02,
          }),
        },
        {
          providerId: 'provider-openai',
          providerName: 'openai',
          modelId: 'model-gpt',
          modelName: 'gpt-5',
          providerKind: 'model',
          billingMode: 'metered',
          usage: {
            finishReason: 'stop',
            usage: { promptTokens: 50, completionTokens: 10, costUsd: 0.01 },
          },
        },
        {
          providerId: 'provider-local',
          providerName: 'lmstudio',
          modelId: 'model-qwen',
          modelName: 'qwen',
          providerKind: 'model',
          billingMode: 'local',
          usage: JSON.stringify({
            inputTokens: 30,
            outputTokens: 20,
            totalTokens: 50,
            costStatus: 'local',
            costUsd: 0,
          }),
        },
      ],
    } as never);

    const report = await useCase.execute();

    expect(report).toMatchObject({
      calls: 3,
      hookCalls: 1,
      inputTokens: 180,
      outputTokens: 55,
      totalTokens: 235,
      cachedInputTokens: 40,
      reasoningTokens: 5,
      costUsd: 0.03,
      localCalls: 1,
      pricedCalls: 2,
      unpricedCalls: 0,
    });
    expect(report.providers.map((provider) => provider.providerName)).toEqual(['openai', 'lmstudio']);
    expect(report.providers[0]).toMatchObject({
      calls: 2,
      hookCalls: 1,
      inputTokens: 150,
      outputTokens: 35,
      totalTokens: 185,
      models: [{ modelName: 'gpt-5', calls: 2, totalTokens: 185 }],
    });
  });

  it('ignores malformed usage and labels ACP calls without a model entity', async () => {
    const useCase = new QueryAiUsageUseCase({
      query: async () => [
        {
          providerId: null,
          providerName: null,
          modelId: 'codex',
          modelName: null,
          providerKind: 'acp',
          usage: '{invalid',
        },
        {
          providerId: null,
          providerName: null,
          modelId: 'codex',
          modelName: null,
          providerKind: 'acp',
          usage: { inputTokens: 12, outputTokens: 3 },
        },
      ],
    } as never);

    const report = await useCase.execute();

    expect(report.calls).toBe(1);
    expect(report.providers[0]).toMatchObject({
      providerName: 'ACP',
      models: [{ modelName: 'codex', totalTokens: 15 }],
    });
  });

  it('reads current columns and historical terminal event payloads from SQLite', async () => {
    const dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [TraceEventEntity],
      synchronize: true,
    }).initialize();
    try {
      await dataSource.query('CREATE TABLE provider_entity (id varchar PRIMARY KEY, name varchar NOT NULL, billingMode varchar NOT NULL)');
      await dataSource.query('CREATE TABLE model_entity (id varchar PRIMARY KEY, name varchar NOT NULL, providerId varchar)');
      await dataSource.query('CREATE TABLE project_entity (id varchar PRIMARY KEY, name varchar NOT NULL, localFolderPath varchar)');
      await dataSource.query('CREATE TABLE execution_trace_entity (id varchar PRIMARY KEY, projectId varchar)');
      await dataSource.query(
        'CREATE TABLE execution_model_call_entity (id varchar PRIMARY KEY, executionId varchar, modelId varchar, providerKind varchar, usage text, createdAt datetime)',
      );
      await dataSource.query("INSERT INTO provider_entity VALUES ('provider-1', 'openai', 'metered')");
      await dataSource.query("INSERT INTO model_entity VALUES ('model-1', 'gpt-5', 'provider-1')");
      await dataSource.query("INSERT INTO project_entity VALUES ('proj-alpha', 'Alpha App', '/tmp/alpha'), ('proj-beta', 'Beta API', '/tmp/beta')");
      await dataSource.query("INSERT INTO execution_trace_entity VALUES ('hook-trace', 'proj-alpha'), ('chat-trace', 'proj-beta')");
      await dataSource.query(
        `INSERT INTO execution_model_call_entity VALUES
          ('call-current', 'hook-trace', 'model-1', 'model', '{"inputTokens":10,"outputTokens":2,"costUsd":0.01}', '2026-08-21'),
          ('call-legacy', 'chat-trace', 'model-1', 'model', NULL, '2026-08-20')`,
      );
      await dataSource.getRepository(TraceEventEntity).save([
        {
          id: 'event-current',
          traceId: 'hook-trace',
          sequence: 1,
          modelCallId: 'call-current',
          type: 'model.response.completed',
          payload: { usage: { inputTokens: 999 } },
          occurredAt: new Date(),
        },
        {
          id: 'event-legacy',
          traceId: 'chat-trace',
          sequence: 1,
          modelCallId: 'call-legacy',
          type: 'model.response.completed',
          payload: { usage: { inputTokens: 20, outputTokens: 4 } },
          occurredAt: new Date(),
        },
        {
          id: 'hook-origin',
          traceId: 'hook-trace',
          sequence: 2,
          type: 'hook.model-run.started',
          payload: { parentRunId: 'parent-1', actionPath: ['agent-1'] },
          occurredAt: new Date(),
        },
      ]);

      const report = await new QueryAiUsageUseCase(dataSource).execute();

      expect(report).toMatchObject({
        calls: 2,
        hookCalls: 1,
        inputTokens: 30,
        outputTokens: 6,
        totalTokens: 36,
      });
      expect(report.providers[0].models[0]).toMatchObject({
        modelName: 'gpt-5',
        calls: 2,
        totalTokens: 36,
      });
      expect(report.projects.map((p) => p.projectName)).toEqual(['Alpha App', 'Beta API']);
      expect(AiUsageReportSchema.parse(report).hookCalls).toBe(1);

      const alphaOnly = await new QueryAiUsageUseCase(dataSource).execute({
        scope: 'project',
        projectId: 'proj-alpha',
      });
      expect(alphaOnly.calls).toBe(1);
      expect(alphaOnly.hookCalls).toBe(1);
      expect(alphaOnly.totalTokens).toBe(12);
      expect(alphaOnly.costUsd).toBe(0.01);
      // Full project comparison list stays intact even when drilling into one project
      expect(alphaOnly.projects.length).toBe(2);
    } finally {
      await dataSource.destroy();
    }
  });
});

it('distinguishes absent metrics, measured zero, mixed partial usage and unknown costs', async () => {
  const rows = [{ usage: {} }, { usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } }, { usage: { inputTokens: 10 } }].map((row) => ({
    providerKind: 'acp',
    modelId: 'cursor-selected',
    providerId: null,
    modelName: null,
    providerName: null,
    billingMode: null,
    hookCall: 0,
    ...row,
  }));
  const report = await new QueryAiUsageUseCase({
    query: async () => rows,
  } as never).execute();
  expect(report).toMatchObject({
    calls: 3,
    unmeasuredCalls: 2,
    inputTokens: 10,
    outputTokens: 0,
    totalTokens: 0,
    costUsd: null,
  });
  const unknown = await new QueryAiUsageUseCase({
    query: async () => [rows[0]],
  } as never).execute();
  expect(unknown).toMatchObject({
    calls: 1,
    unmeasuredCalls: 1,
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
  });
  expect(AiUsageReportSchema.safeParse(unknown).success).toBe(true);
});
