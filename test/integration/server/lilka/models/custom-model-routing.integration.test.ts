import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { generateText, streamText } from 'ai';
import type { PinoLogger } from 'nestjs-pino';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentRepositoryAdapter } from '@/server/lilka/agents/outbound/adapters/agent.repository.adapter';
import { diagnoseExecutor } from '@/server/lilka/messages/domain/services/executor-readiness';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { CustomModelService } from '@/server/lilka/models/domain/services/custom-model.service';
import { RouterModelFactory } from '@/server/lilka/models/domain/services/router-model.factory';
import { referencedModelIds } from '@/server/lilka/models/outbound/adapters/model-reference-guard';
import { ModelsRepositoryAdapter } from '@/server/lilka/models/outbound/adapters/models.repository.adapter';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProvidersRepositoryAdapter } from '@/server/lilka/providers/outbound/adapters/providers.repository.adapter';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import type { CustomModelRouterConfig } from '@/server/shared/types/custom-model-router';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as unknown as PinoLogger;

describe('Custom model router config and routing persistence', () => {
  test('independent routers persist, preserve credential identities and hydrate as one engine with protected dependencies', async () => {
    const db = await createLilkaSqliteDataSource().initialize();
    try {
      const provider = await db.getRepository(ProviderEntity).save({
        name: 'openai',
        baseUrl: 'https://fixture.invalid',
        apiKey: 'fixture',
        credentials: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Explicit', apiKey: 'fixture-explicit' }],
      });
      const models = db.getRepository(ModelEntity);
      const a = await models.save({ provider, name: 'candidate', contextWindow: 8192, inputModalities: ['text', 'image'], supportsTools: true });
      const b = await models.save({ provider, name: 'other candidate', contextWindow: 4096, inputModalities: ['text'], supportsTools: false });
      const judge = await models.save({ provider, name: 'judge', interactionKind: 'choice' });
      const service = new CustomModelService(db);
      const config: CustomModelRouterConfig = {
        version: 1,
        candidates: [{ type: 'model', id: a.id, credentialId: provider.credentials![0].id as typeof a.id }],
        decisionModel: { type: 'model', id: judge.id },
        mode: 'select',
        criteria: 'Correção e clareza',
        timeoutMs: 1000,
        decisionTimeoutMs: 1000,
        maxOutputTokens: 1000,
      };
      const first = await service.save({ name: 'Router 1', routerConfig: config });
      const second = await service.save({ name: 'Router 2', routerConfig: { ...config, candidates: [{ type: 'model', id: b.id }] } });
      expect(first.id).not.toBe(second.id);
      expect(first.contextWindow).toBe(8192);
      expect(first.supportsTools).toBe(true);
      expect(first.inputModalities).toEqual(['text', 'image']);
      expect(second.contextWindow).toBe(4096);
      expect(second.supportsTools).toBe(false);
      expect((await models.findOneByOrFail({ id: first.id })).routerConfig).toEqual(config);
      expect((await models.findOneByOrFail({ id: second.id })).routerConfig?.candidates[0].id).toBe(b.id);
      expect(first.executionSequence).toBeNull();
      const agents = db.getRepository(AgentEntity);
      const agent = await agents.save({ name: 'Router agent', executionSequence: [{ type: 'model', id: first.id }] });
      const repository = new AgentRepositoryAdapter(agents, db.getRepository(ToolCallPermissionEntity), models, db.getRepository(AcpProviderEntity), logger);
      const hydrated = await repository.findAgentById(agent.id);
      expect(hydrated.resolvedExecutionSequence).toHaveLength(1);
      expect(hydrated.resolvedExecutionSequence![0].entity.routerConfig).toEqual(config);
      expect(hydrated.resolvedExecutionSequence![0].entity.routerParticipants).toHaveLength(2);
      expect(diagnoseExecutor(hydrated).status).toBe('configured');
      expect(await referencedModelIds(db.manager, [a.id, b.id, judge.id], false)).toEqual(new Set([a.id, b.id, judge.id]));
      await expect(service.save({ name: 'Nested', routerConfig: { ...config, candidates: [{ type: 'model', id: first.id }] } })).rejects.toThrow(
        'generativo concreto',
      );
      await expect(service.save({ name: 'Choice participant', routerConfig: { ...config, candidates: [{ type: 'model', id: judge.id }] } })).rejects.toThrow(
        'generativo concreto',
      );
      await expect(service.save({ name: 'ACP', routerConfig: { ...config, decisionModel: { type: 'acp', id: a.id } as any } })).rejects.toThrow();
      await expect(
        service.save({ name: 'Choice synthesis', routerConfig: { ...config, mode: 'synthesize', synthesisModel: { type: 'model', id: judge.id } } }),
      ).rejects.toThrow('generativo concreto');
      await expect(service.save({ name: 'Missing synthesis', routerConfig: { ...config, mode: 'auto' } })).rejects.toThrow('mesclar respostas');
      await expect(
        service.save({
          name: 'Missing credential',
          routerConfig: { ...config, candidates: [{ type: 'model', id: a.id, credentialId: '00000000-0000-4000-8000-000000000002' as typeof a.id }] },
        }),
      ).rejects.toThrow('não existe');
      await expect(service.save({ name: 'Both', routerConfig: config, executionSequence: [{ type: 'model', id: a.id }] })).rejects.toThrow(
        'sequência ou router',
      );
      const unsupportedProvider = await db.getRepository(ProviderEntity).save({ name: 'github-copilot-account', baseUrl: '' });
      const unsupported = await models.save({ name: 'Copilot', provider: unsupportedProvider });
      await expect(service.save({ name: 'Unsupported', routerConfig: { ...config, candidates: [{ type: 'model', id: unsupported.id }] } })).rejects.toThrow(
        'GitHub Copilot',
      );
      const synth = await service.save({
        id: first.id,
        name: 'Synth',
        routerConfig: { ...config, mode: 'synthesize', synthesisModel: { type: 'model', id: b.id } },
      });
      expect(synth.routerConfig?.mode).toBe('synthesize');
      expect(synth.contextWindow).toBe(4096);
      expect(synth.inputModalities).toEqual(['text']);
      await models
        .createQueryBuilder()
        .update()
        .set({ contextWindow: () => 'NULL', inputModalities: [] })
        .where('id = :id', { id: a.id })
        .execute();
      const unknown = await service.save({ id: first.id, name: 'Unknown metadata', routerConfig: config });
      expect(unknown.contextWindow).toBeUndefined();
      expect((await models.findOneByOrFail({ id: first.id })).contextWindow).toBeNull();
      expect(unknown.inputModalities).toEqual([]);
      const sequence = await service.save({ id: second.id, name: 'Sequence', executionSequence: [{ type: 'model', id: b.id }] });
      expect(sequence.routerConfig).toBeNull();
    } finally {
      await db.destroy();
    }
  });

  test('custom routes persist HTTP model key identities and reject ACP entries', async () => {
    const db = await createLilkaSqliteDataSource().initialize();
    try {
      const providers = db.getRepository(ProviderEntity);
      const provider = await providers.save(
        providers.create({
          name: 'openai',
          baseUrl: 'https://synthetic.invalid',
          apiKey: 'default',
          credentials: [
            {
              id: '00000000-0000-4000-8000-000000000001',
              name: 'Work',
              apiKey: 'work',
            },
          ],
        }),
      );
      const models = db.getRepository(ModelEntity);
      const concrete = await models.save(models.create({ provider, name: 'synthetic-model' }));
      const acps = db.getRepository(AcpProviderEntity);
      const acp = await acps.save(acps.create({ name: 'Synthetic ACP', command: 'synthetic' }));
      const service = new CustomModelService(db);
      await expect(
        service.save({
          name: 'ACP not allowed',
          executionSequence: [
            { type: 'model', id: concrete.id },
            { type: 'acp', id: acp.id },
          ] as never,
        }),
      ).rejects.toThrow(/não podem participar de modelos personalizados/i);
      const sequence = [
        {
          type: 'model' as const,
          id: concrete.id,
          credentialId: provider.credentials![0].id as typeof concrete.id,
        },
        { type: 'model' as const, id: concrete.id },
      ];
      const custom = await service.save({
        name: 'My route',
        executionSequence: sequence,
      });
      expect(await service.sequence(custom.id)).toEqual(sequence);
      const agentRepo = db.getRepository(AgentEntity);
      const agent = await agentRepo.save(
        agentRepo.create({
          name: 'Synthetic agent',
          executionSequence: [{ type: 'model', id: custom.id }],
        }),
      );
      const repository = new AgentRepositoryAdapter(agentRepo, db.getRepository(ToolCallPermissionEntity), models, acps, logger);
      const hydrated = await repository.findAgentById(agent.id);
      expect(hydrated.model).toBeNull();
      expect(hydrated.resolvedExecutionSequence?.map((entry) => entry.type)).toEqual(['model', 'model']);
      expect(hydrated.resolvedExecutionSequence?.map((entry) => entry.entity.provider.apiKey)).toEqual(['work', 'default']);
      expect(
        (
          await models.findOneOrFail({
            where: { id: concrete.id },
            relations: ['provider'],
          })
        ).provider.apiKey,
      ).toBe('default');
      await expect(
        service.save({
          name: 'Nested',
          executionSequence: [{ type: 'model', id: custom.id }],
        }),
      ).rejects.toThrow();
      const providerRepository = new ProvidersRepositoryAdapter(logger, providers);
      await expect(providerRepository.update(provider.id, { credentials: [] })).rejects.toThrow('chave utilizada');
      expect((await providers.findOneByOrFail({ id: provider.id })).credentials?.length).toBe(1);
    } finally {
      await db.destroy();
    }
  }, 30000);
});

describe('Router model factory through persisted configuration and real HTTP adapters', () => {
  const candidateCredential = '00000000-0000-4000-8000-000000000011';
  const decisionCredential = '00000000-0000-4000-8000-000000000012';
  const fixtureTokens = { candidate: 'fixture-candidate-explicit', decision: 'fixture-decision-explicit', primary: 'fixture-primary-unused' };
  type DecisionBehavior = 'select' | 'synthesize' | 'invalid' | 'http-error';
  type Receipt = { path: string; model: string; selectedAuth: boolean; body: Record<string, any> };

  async function fixture(run: (context: Awaited<ReturnType<typeof setup>>) => Promise<void>, decisionBase = '') {
    const context = await setup(decisionBase);
    try {
      await run(context);
    } finally {
      context.server.stop(true);
      await context.db.destroy();
    }
  }

  async function setup(decisionBase: string) {
    const receipts: Receipt[] = [];
    let behavior: DecisionBehavior = 'select';
    let activeCandidates = 0;
    let peakCandidates = 0;
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      async fetch(request) {
        const path = new URL(request.url).pathname;
        const body = (await request.json()) as Record<string, any>;
        const model = String(body.model);
        const selectedAuth =
          request.headers.get('authorization') === `Bearer ${model.startsWith('candidate') ? fixtureTokens.candidate : fixtureTokens.decision}`;
        receipts.push({ path, model, selectedAuth, body });
        if (path === '/v1/systemone') {
          if (behavior === 'http-error') return Response.json({ error: 'fixture decision unavailable' }, { status: 503 });
          return Response.json({
            answers: {
              router: { type: 'choice', choice: behavior === 'invalid' ? 'unknown-option' : behavior === 'synthesize' ? 'synthesize' : 'candidate-2' },
            },
          });
        }
        if (path !== '/v1/chat/completions') return Response.json({ error: 'Unexpected fixture endpoint' }, { status: 404 });
        let content: string;
        if (model.startsWith('candidate')) {
          activeCandidates++;
          peakCandidates = Math.max(peakCandidates, activeCandidates);
          await Bun.sleep(30);
          activeCandidates--;
          content = model === 'candidate-a' ? 'Discard this candidate.' : 'The chosen answer is 42.';
        } else if (model === 'judge-generative') {
          content = JSON.stringify({ action: 'select', candidateIds: ['candidate-2'] });
        } else {
          content = 'Combined answer: 42, with context from both candidates.';
        }
        return Response.json({
          id: 'fixture-completion',
          object: 'chat.completion',
          created: 1,
          model,
          choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
        });
      },
    });
    const db = await createLilkaSqliteDataSource().initialize();
    try {
      const providerRepo = db.getRepository(ProviderEntity);
      const provider = await providerRepo.save({
        name: 'fixture-router-http',
        baseUrl: `${server.url.origin}/v1`,
        apiKey: fixtureTokens.primary,
        credentials: [
          { id: candidateCredential, name: 'Candidate explicit', apiKey: fixtureTokens.candidate },
          { id: decisionCredential, name: 'Decision explicit', apiKey: fixtureTokens.decision },
        ],
      });
      const typesafe = await providerRepo.save({
        name: 'typesafe',
        baseUrl: `${server.url.origin}${decisionBase}`,
        apiKey: fixtureTokens.decision,
        credentials: [{ id: decisionCredential, name: 'Decision explicit', apiKey: fixtureTokens.decision }],
      });
      const modelRepo = db.getRepository(ModelEntity);
      const a = await modelRepo.save({ provider, name: 'candidate-a' });
      const b = await modelRepo.save({ provider, name: 'candidate-b' });
      const judge = await modelRepo.save({ provider: typesafe, name: 'system-one-judge', interactionKind: 'choice' });
      const generativeJudge = await modelRepo.save({ provider, name: 'judge-generative' });
      const synthesis = await modelRepo.save({ provider, name: 'synthesis' });
      const repository = new ModelsRepositoryAdapter(modelRepo, providerRepo, logger);
      const ai = new AiPort(logger, new CustomOpenAiCompatibleProviderFactory(), undefined, new RouterModelFactory(repository));
      const service = new CustomModelService(db);
      const config: CustomModelRouterConfig = {
        version: 1,
        candidates: [
          { type: 'model', id: a.id, credentialId: candidateCredential },
          { type: 'model', id: b.id, credentialId: candidateCredential },
        ],
        decisionModel: { type: 'model', id: judge.id },
        mode: 'select',
        timeoutMs: 2000,
        decisionTimeoutMs: 2000,
        maxOutputTokens: 256,
        criteria: 'Correctness and relevance',
      };
      const resolve = async (overrides: Partial<CustomModelRouterConfig> = {}) => {
        const saved = await service.save({ name: `HTTP router ${crypto.randomUUID()}`, routerConfig: { ...config, ...overrides } });
        return ai.getModelInstanceAsync({ id: saved.id, name: saved.name, provider: { name: 'custom-models', baseUrl: '', apiKey: '', authFields: [] } });
      };
      return {
        db,
        server,
        receipts,
        resolve,
        config,
        synthesis,
        generativeJudge,
        setBehavior(value: DecisionBehavior) {
          behavior = value;
        },
        peak: () => peakCandidates,
      };
    } catch (error) {
      server.stop(true);
      await db.destroy();
      throw error;
    }
  }

  for (const base of ['', '/v1']) {
    test(`System 1 resolves ${base || 'origin'} to /v1/systemone and decides every interaction`, async () =>
      fixture(async (context) => {
        const model = await context.resolve();
        const first = await generateText({ model, prompt: 'What is the answer?', maxRetries: 0 });
        const second = streamText({ model, prompt: 'Answer again with the full context.', maxRetries: 0 });
        expect(first.text).toBe('The chosen answer is 42.');
        expect(await second.text).toBe('The chosen answer is 42.');
        expect(context.peak()).toBe(2);
        const decisions = context.receipts.filter((entry) => entry.path === '/v1/systemone');
        expect(decisions).toHaveLength(2);
        expect(context.receipts.every((entry) => entry.selectedAuth)).toBe(true);
        expect(context.receipts.filter((entry) => entry.model.startsWith('candidate'))).toHaveLength(4);
        for (const decision of decisions) {
          expect(decision.body.questions.router.type).toBe('choice');
          expect(Object.keys(decision.body.questions.router.criteria)).toEqual(['candidate-1', 'candidate-2']);
          expect(decision.body).not.toHaveProperty('tools');
          expect(JSON.stringify(decision.body.state)).toContain('The chosen answer is 42.');
        }
      }, base));
  }

  test('auto mode invokes a generative synthesis only after the System 1 choice', async () =>
    fixture(async (context) => {
      context.setBehavior('synthesize');
      const model = await context.resolve({ mode: 'auto', synthesisModel: { type: 'model', id: context.synthesis.id, credentialId: decisionCredential } });
      const result = await generateText({ model, prompt: 'Combine the evidence.', maxRetries: 0 });
      expect(result.text).toBe('Combined answer: 42, with context from both candidates.');
      expect(
        context.receipts
          .slice(0, 2)
          .map((entry) => entry.model)
          .sort(),
      ).toEqual(['candidate-a', 'candidate-b']);
      expect(context.receipts.slice(2).map((entry) => entry.model)).toEqual(['system-one-judge', 'synthesis']);
      expect(context.receipts.every((entry) => entry.selectedAuth)).toBe(true);
      const synthesis = context.receipts.at(-1)!;
      expect(JSON.stringify(synthesis.body.messages)).toContain('Discard this candidate.');
      expect(JSON.stringify(synthesis.body.messages)).toContain('The chosen answer is 42.');
      expect(synthesis.body).not.toHaveProperty('tools');
    }));

  test('invalid and unavailable System 1 decisions never bypass the judge or expose candidate text', async () =>
    fixture(async (context) => {
      const model = await context.resolve();
      for (const behavior of ['invalid', 'http-error'] as const) {
        context.setBehavior(behavior);
        await expect(generateText({ model, prompt: 'Choose safely.', maxRetries: 0 })).rejects.toThrow(
          behavior === 'invalid' ? 'ROUTER_DECISION_INVALID' : 'ROUTER_DECISION_HTTP_503',
        );
      }
      expect(context.receipts.filter((entry) => entry.path === '/v1/systemone')).toHaveLength(2);
      expect(context.receipts.some((entry) => entry.model === 'synthesis')).toBe(false);
    }));

  test('generative judge uses its explicitly selected credential through the actual AiPort adapter', async () =>
    fixture(async (context) => {
      const model = await context.resolve({ decisionModel: { type: 'model', id: context.generativeJudge.id, credentialId: decisionCredential } });
      const result = await generateText({ model, prompt: 'Choose the correct answer.', maxRetries: 0 });
      expect(result.text).toBe('The chosen answer is 42.');
      expect(
        context.receipts
          .slice(0, 2)
          .map((entry) => entry.model)
          .sort(),
      ).toEqual(['candidate-a', 'candidate-b']);
      expect(context.receipts[2].model).toBe('judge-generative');
      expect(context.receipts.every((entry) => entry.selectedAuth)).toBe(true);
      expect(context.receipts.some((entry) => entry.path === '/v1/systemone')).toBe(false);
    }));
});
