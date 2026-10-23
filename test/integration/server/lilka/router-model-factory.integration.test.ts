import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { generateText, streamText } from 'ai';
import type { PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { CustomModelService } from '@/server/lilka/models/domain/services/custom-model.service';
import { RouterModelFactory } from '@/server/lilka/models/domain/services/router-model.factory';
import { ModelsRepositoryAdapter } from '@/server/lilka/models/outbound/adapters/models.repository.adapter';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import type { CustomModelRouterConfig } from '@/server/shared/types/custom-model-router';
import { createLilkaSqliteDataSource } from '../../../shared/lilka-sqlite-test-db';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as unknown as PinoLogger;
const candidateCredential = '00000000-0000-4000-8000-000000000011';
const decisionCredential = '00000000-0000-4000-8000-000000000012';
// Disposable fixture tokens are compared in memory; no service credentials are read or logged.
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
          answers: { router: { type: 'choice', choice: behavior === 'invalid' ? 'unknown-option' : behavior === 'synthesize' ? 'synthesize' : 'candidate-2' } },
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

describe('router model factory through persisted configuration and real HTTP adapters', () => {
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
