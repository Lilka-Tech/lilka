import { expect, test } from 'bun:test';
import { DecisionModelRegistryService } from '@/server/lilka/cognitive-runtime/application/services/decision-model-registry.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import { TypedDecisionQuestionService } from '@/server/lilka/cognitive-runtime/domain/services/typed-decision-question.service';
import { createProductionOperationalHarness, operationalPrompts } from '../../../fixtures/cognitive-runtime/production-operational-harness';

const enabled = process.env.LILKA_COGNITIVE_LAYA === '1';
if (enabled)
  test('real Laya production adapter and public persisted four-transport gate', async () => {
    const port = Number(process.env.LILKA_MCP_LIVE_RELAY_PORT);
    if (!port) throw new Error('REAL_MCP_AUTH_BLOCKED: live broker relay port required; pre-supplied issue evidence is not accepted');
    let pending: { nonce: string; startedAt: string } | null = null;
    let deliver: ((value: Record<string, unknown>) => void) | undefined;
    let brokerResult: Record<string, unknown> | undefined;
    const relay = Bun.serve({
      hostname: '127.0.0.1',
      port,
      async fetch(request) {
        if (request.method === 'GET') return Response.json({ pending });
        const payload = (await request.json()) as {
          nonce: string;
          result: Record<string, unknown>;
        };
        if (!pending || payload.nonce !== pending.nonce || !deliver) return new Response('No matching live request', { status: 409 });
        brokerResult = payload.result;
        deliver(payload.result);
        deliver = undefined;
        pending = null;
        return Response.json({ accepted: true });
      },
    });
    const h = await createProductionOperationalHarness({
      layaEndpoint: process.env.LILKA_COGNITIVE_LAYA_ENDPOINT ?? 'http://127.0.0.1:1235/v1/systemone',
      mcpRead: () => {
        pending = {
          nonce: crypto.randomUUID(),
          startedAt: new Date().toISOString(),
        };
        return new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('REAL_MCP_AUTH_BLOCKED: live broker result timed out')), 55_000);
          deliver = (value) => {
            clearTimeout(timeout);
            resolve(value);
          };
        });
      },
    });
    try {
      const engine = (await h.app.get(DecisionModelRegistryService).resolveEngine({ kind: 'decision', id: h.decision.id }))!;
      const planner = new TypedDecisionQuestionService();
      const questions = [
        {
          id: 'choice',
          kind: 'choice' as const,
          instruction: 'Select the Jira reader',
          options: [
            { id: 'jira', label: 'Read Jira tickets', kind: 'tool' },
            { id: 'folder', label: 'Find folders', kind: 'tool' },
          ],
        },
        {
          id: 'score',
          kind: 'score' as const,
          instruction: 'Rate Jira reader suitability for Jira tickets',
          levels: [
            { id: 'low', label: 'Unsuitable', value: 10 },
            { id: 'high', label: 'Suitable', value: 100 },
          ],
        },
        {
          id: 'noul',
          kind: 'noul' as const,
          proposition: 'The Jira reader can read Jira tickets.',
        },
      ];
      const state = new RuntimeStateBuilderService().build({
        agent: h.agent,
        goal: 'Qualify typed provider',
        availableTools: [],
      });
      const answer = await engine.adapter.decide({
        domain: 'tool_routing',
        state,
        space: {
          domain: 'tool_routing',
          candidateSetVersion: state.stateVersion,
          questions,
        },
        backendConfig: engine.backendConfig,
        externalModelId: engine.externalModelId,
        timeoutMs: 60_000,
      });
      const normalized = planner.normalizeBatch(questions, answer.answers!, {
        threshold: 0,
        lowConfidenceAction: 'abstain',
      });
      expect(normalized.map((item) => item.kind)).toEqual(['choice', 'score', 'noul']);
      expect(normalized[0]).toMatchObject({
        selectedId: 'jira',
        disposition: 'qualified',
      });
      expect(normalized[1]).toMatchObject({
        kind: 'score',
        disposition: 'qualified',
        probabilities: { low: expect.any(Number), high: expect.any(Number) },
      });
      expect(normalized[2]).toMatchObject({
        kind: 'noul',
        probabilityTrue: expect.any(Number),
        disposition: 'qualified',
      });
      const results = [];
      for (const prompt of operationalPrompts) {
        const result = await h.run(prompt);
        console.info('REAL_CLOSED_TRACE', prompt, result.persisted.closedTrace);
        results.push(result);
      }
      expect(results.map(({ run }) => run?.status)).toEqual(['completed', 'completed', 'completed', 'completed']);
      expect(new Set(results.map(({ persisted }) => persisted.effectivePolicyHash)).size).toBe(1);
      expect(new Set(results.map(({ persisted }) => persisted.capabilitySetHash)).size).toBe(1);
      const firstIssue = (brokerResult?.issues as Array<{ key: string }> | undefined)?.[0]?.key;
      expect(firstIssue).toMatch(/^ECD-/);
      expect(brokerResult?.integration).toBe('atlassian-dgo-jira');
      expect(brokerResult?.tool).toBe('jira_get');
      const outputs = results.map(({ assistant }) => JSON.stringify(assistant?.content));
      expect(outputs[0]).toContain(firstIssue!);
      expect(results.map(({ persisted }) => persisted.closedTrace.at(-1)?.outcome)).toEqual(['done', 'done', 'done', 'done']);
      expect(outputs[1]).toContain('/nested/regression-target');
      expect(outputs[2]).toContain('tracked.txt');
      expect(results[2]!.gitAfter).toBe(results[2]!.gitBefore);
      expect(outputs[3]).toContain(h.source.id);
      expect(outputs[3]).not.toContain('Bananas');
      expect(h.generativeCalls).toEqual([]);
      expect(h.stub.modelRequests).toEqual([]);
      expect(h.requests.filter((url) => /chat\/completions|responses|:1234\//.test(url))).toEqual([]);
      expect(h.requests.every((url) => h.allowedRequestUrls.includes(url))).toBe(true);
    } finally {
      await h.close();
      relay.stop(true);
    }
  }, 240_000);
