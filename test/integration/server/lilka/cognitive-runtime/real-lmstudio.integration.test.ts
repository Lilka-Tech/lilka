import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { generateText } from 'ai';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionValidationService } from '@/server/lilka/cognitive-runtime/domain/services/decision-validation.service';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import type { RuntimeStateSnapshot } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { createRealLmStudioHarness } from '../../../../fixtures/cognitive-runtime/real-lmstudio-harness';

// Missing/failed local inference is a test failure after explicit opt-in, never a runtime skip.
// These prove actual SDK adapters and SQL model configuration; full persisted Agent E2E is separate.
const enabled = process.env.LILKA_COGNITIVE_LMSTUDIO === '1';

describe.skipIf(!enabled)('CRU-04/12/14/29 actual LM Studio model engine', () => {
  test('selects only runtime-owned closed tool candidates through the real model adapter', async () => {
    const harness = await createRealLmStudioHarness();
    try {
      const state: RuntimeStateSnapshot = {
        stateVersion: randomUUID(),
        goal: 'Look up the weather forecast. Select the weather tool. Do not send mail.',
        availableTools: [
          { name: 'weather', description: 'Read the weather forecast' },
          { name: 'mail', description: 'Send an email message' },
        ],
        constraints: { allowSystem2: false, allowCompletion: false },
        permissions: { toolUseMode: 'direct', toolPermissionCount: 2 },
      };
      const space = new DecisionCandidateBuilderService().build('tool_routing', state);
      const result = await harness.decision.decide({ domain: 'tool_routing', state, space, timeoutMs: 90_000 });
      const validated = new DecisionValidationService().validate(space, result, space.candidateSetVersion);
      expect(validated.valid).toBe(true);
      expect(validated.result?.routingAction).toBe('INVOKE_TOOL');
      expect(validated.result?.selectedToolName).toBe('weather');
      expect(result.backend).toBe('model');
      expect(result.fanOutUsed).toBe(false);
      expect(result.confidence).toBeUndefined();
      console.info(
        JSON.stringify({
          model: harness.modelName,
          boundary: 'actual-ai-port-model-decision',
          selections: result.selections,
          elapsedMs: result.durationMs,
          status: 'PASS',
        }),
      );
    } finally {
      await harness.close();
    }
  }, 100_000);

  test('generates a fresh value using the configured generation route and real local provider', async () => {
    const harness = await createRealLmStudioHarness();
    try {
      const marker = `LILKA_LOCAL_${randomUUID().replaceAll('-', '')}`;
      const policy = CognitivePolicySchema.parse({
        version: 1,
        controller: 'generative',
        routes: {
          loop: { engines: [{ kind: 'model', id: harness.model.id }] },
          generation: { engines: [{ kind: 'model', id: harness.model.id }], timeoutMs: 90_000 },
        },
      });
      const result = await generateText({
        model: harness.router.createModel(policy, 'generation', {}),
        prompt: `Reply with exactly this token and no formatting: ${marker}`,
        maxOutputTokens: 1024,
        maxRetries: 0,
      });
      expect(result.text.trim()).toBe(marker);
      expect(result.finishReason).toBe('stop');
      expect(result.usage.outputTokens).toBeGreaterThan(0);
      console.info(
        JSON.stringify({ model: harness.modelName, boundary: 'actual-policy-generation', output: result.text, usage: result.usage, status: 'PASS' }),
      );
    } finally {
      await harness.close();
    }
  }, 100_000);

  test('uses the coding route to produce code that passes independent function assertions', async () => {
    const harness = await createRealLmStudioHarness();
    try {
      const policy = CognitivePolicySchema.parse({
        version: 1,
        controller: 'generative',
        routes: {
          loop: { engines: [{ kind: 'model', id: harness.model.id }] },
          coding: { engines: [{ kind: 'model', id: harness.model.id }], timeoutMs: 90_000 },
        },
      });
      const result = await generateText({
        model: harness.router.createModel(policy, 'coding', {}),
        prompt:
          'Define a JavaScript function named sumEven that accepts a list of finite numbers and returns the sum of its even values. Empty list returns zero. Return only executable JavaScript; do not use code fences, imports, or explanations.',
        maxOutputTokens: 2048,
        maxRetries: 0,
      });
      expect(result.finishReason).toBe('stop');
      expect(result.text).not.toContain('```');
      // Execute generated code in a fresh VM without process/require and with bounded evaluation.
      const { runInNewContext } = await import('node:vm');
      const code = `${result.text}\n;[sumEven([]), sumEven([1,2,3,4]), sumEven([-4,-3,2,0]), sumEven([1,3,5])]`;
      const values: unknown = runInNewContext(code, Object.create(null), { timeout: 1_000 });
      expect(Array.from(values as number[])).toEqual([0, 6, -2, 0]);
      console.info(
        JSON.stringify({ model: harness.modelName, boundary: 'actual-policy-coding', code: result.text, values, usage: result.usage, status: 'PASS' }),
      );
    } finally {
      await harness.close();
    }
  }, 100_000);

  test('honors deliberate absence of fallback, then recovers a real engine error only through the configured fallback', async () => {
    const harness = await createRealLmStudioHarness();
    try {
      // A wrong remote model name can still succeed on LM Studio. Exercise a real
      // connection refusal instead, without substituting any provider response.
      const reservation = createServer();
      await new Promise<void>((resolve, reject) => {
        reservation.once('error', reject);
        reservation.listen(0, '127.0.0.1', resolve);
      });
      const address = reservation.address();
      await new Promise<void>((resolve, reject) => reservation.close((error) => (error ? reject(error) : resolve())));
      if (!address || typeof address === 'string') throw new Error('Could not reserve an unused loopback port');
      const unavailableProvider = await harness.db.getRepository(ProviderEntity).save({
        name: harness.model.provider.name,
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        apiKey: '',
        authFields: [],
        configurationRequired: false,
      });
      const unavailable = await harness.db
        .getRepository(ModelEntity)
        .save({ provider: unavailableProvider, name: harness.model.name, supportsTools: true, supportsStreaming: true });
      const policy = CognitivePolicySchema.parse({
        version: 1,
        controller: 'generative',
        routes: {
          loop: { engines: [{ kind: 'model', id: harness.model.id }] },
          generation: {
            engines: [
              { kind: 'model', id: unavailable.id },
              { kind: 'model', id: harness.model.id },
            ],
            fallbackOn: [],
            timeoutMs: 90_000,
          },
        },
      });
      const marker = `LILKA_FALLBACK_${randomUUID().replaceAll('-', '')}`;
      const prompt = `Reply with exactly this token and no formatting: ${marker}`;
      await expect(
        generateText({ model: harness.router.createModel(policy, 'generation', {}), prompt, maxOutputTokens: 1024, maxRetries: 0 }),
      ).rejects.toBeInstanceOf(Error);
      const recovered = CognitivePolicySchema.parse({
        ...policy,
        routes: { ...policy.routes, generation: { ...policy.routes.generation, fallbackOn: ['error'] } },
      });
      const result = await generateText({ model: harness.router.createModel(recovered, 'generation', {}), prompt, maxOutputTokens: 1024, maxRetries: 0 });
      expect(result.text.trim()).toBe(marker);
      expect(result.finishReason).toBe('stop');
      console.info(
        JSON.stringify({
          model: harness.modelName,
          boundary: 'actual-policy-engine-error-and-fallback',
          failedEngine: unavailable.id,
          output: result.text,
          status: 'PASS',
        }),
      );
    } finally {
      await harness.close();
    }
  }, 100_000);
});
