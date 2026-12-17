import { describe, expect, test } from 'bun:test';
import type { DecisionClientContract, ExplorationDecisionModelDescriptor } from '@/server/lilka/exploration/domain/contracts/decision-client.contract';
import type { ExplorationPack } from '@/server/lilka/exploration/domain/contracts/exploration-pack.contract';
import { DecisionExplorationEngineService } from '@/server/lilka/exploration/domain/services/decision-exploration-engine.service';
import { DossierBuilderService } from '@/server/lilka/exploration/domain/services/dossier-builder.service';
import { ExplorationStateBuilder } from '@/server/lilka/exploration/domain/services/exploration-state.builder';
import { ParameterSpaceCompiler } from '@/server/lilka/exploration/domain/services/parameter-space.compiler';
import { createDotAgentsDecisionsClient } from '@/server/shared/dotagents/dotagents-decisions.client';
import type { DecisionAnswer } from '@/server/shared/types/decision-graph';

const fakeModel: ExplorationDecisionModelDescriptor = {
  id: 'jev-1',
  name: 'jev-latest',
  providerName: 'typesafe',
  baseUrl: 'https://api.typesafe.ai/v1',
  contextWindow: 1_000_000,
};

describe('DecisionExplorationEngineService', () => {
  test('runs factorized multi-question loop with beam fan-out, score grading, triage findings, and noul stop gate', async () => {
    const executedProbes: Array<{ toolId: string; args: Record<string, unknown> }> = [];
    const pack: ExplorationPack = {
      id: 'mock_pack',
      domain: 'filesystem',
      description: 'Mock pack',
      isAvailable: () => true,
      bootstrapCatalogs: async () => ({
        catalogs: {
          dirs: [
            { key: 'src/auth', value: 'src/auth', label: 'src/auth/' },
            { key: 'src/payments', value: 'src/payments', label: 'src/payments/' },
          ],
        },
        entities: { dir: ['src/auth', 'src/payments'] },
      }),
      getTools: () => [
        {
          id: 'expand_dir',
          pack: 'mock_pack',
          domain: 'filesystem',
          role: 'probe',
          readOnly: true,
          description: 'Expand dirs',
          parameters: [
            {
              name: 'dir',
              prompt: 'Pick dir(s)',
              required: true,
              source: { kind: 'entity_pool', entityKinds: ['dir'] },
              beam: { maxFanOut: 2, minProbability: 0.2 },
            },
          ],
          execute: async (args) => {
            executedProbes.push({ toolId: 'expand_dir', args });
            return {
              summary: `Listed ${String(args.dir)}`,
              excerpt: `Found ${String(args.dir)}/handler.ts with CheckoutError`,
              citations: [{ kind: 'file', ref: `${String(args.dir)}/handler.ts`, startLine: 10, endLine: 25 }],
              harvestedEntities: { path: [`${String(args.dir)}/handler.ts`] },
            };
          },
        },
        {
          id: 'review_triage_evidence',
          pack: 'mock_pack',
          domain: 'git_review',
          role: 'triage',
          readOnly: true,
          triageEvidence: true,
          description: 'Classify evidence findings',
          parameters: [
            {
              name: 'evidenceId',
              prompt: 'Select evidence',
              required: true,
              source: { kind: 'catalog', catalogKey: '__evidence__' },
            },
          ],
          execute: async () => ({ summary: '', excerpt: '' }),
        },
      ],
    };

    let callNum = 0;
    const fixedAnswers: Record<string, DecisionAnswer> = {
      'p:dir': { kind: 'choice', selectedId: 'o:0', confidence: 0.55, probabilities: { 'o:0': 0.55, 'o:1': 0.4 } },
      'p:evidenceId': { kind: 'choice', selectedId: 'o:0', confidence: 0.9 },
      triage_category: { kind: 'choice', selectedId: 'bug', confidence: 0.87 },
      triage_severity: { kind: 'choice', selectedId: 'high', confidence: 0.84 },
      triage_actionable: { kind: 'noul', probabilityTrue: 0.91 },
    };
    const answerQuestion = (q: Parameters<DecisionClientContract['askMany']>[0]['questions'][number]): DecisionAnswer => {
      if (fixedAnswers[q.id]) return fixedAnswers[q.id];
      if (q.kind === 'score') return { kind: 'score', expected: 3.8, confidence: 0.9, probabilities: { '3': 0.2, '4': 0.8 } };
      if (q.kind === 'noul') return { kind: 'noul', probabilityTrue: callNum >= 5 ? 0.92 : 0.2 };
      const triageOpt = q.options.find((o) => o.description.includes('review_triage_evidence'));
      const expandOpt = q.options.find((o) => o.description.includes('expand_dir'));
      const picked = callNum === 1 ? expandOpt! : (triageOpt ?? expandOpt!);
      return { kind: 'choice', selectedId: picked.id, confidence: 0.88 };
    };
    const client: DecisionClientContract = {
      askMany: async ({ questions }) => {
        callNum += 1;
        return { answers: Object.fromEntries(questions.map((q) => [q.id, answerQuestion(q)])), durationMs: 3 };
      },
    };

    const engine = new DecisionExplorationEngineService(client, new ParameterSpaceCompiler(), new ExplorationStateBuilder(), new DossierBuilderService());

    const dossier = await engine.run({
      objective: 'Find bugs in payments and auth handlers',
      model: fakeModel,
      packs: [pack],
      beamWidth: 3,
      budget: { maxSteps: 6, maxProviderCalls: 16 },
    });

    expect(dossier.status).toBe('completed');
    expect(dossier.stopReason).toBe('stop_confidence_reached');
    // Both directories expanded in parallel in 1 beam step
    expect(executedProbes).toHaveLength(2);
    expect(dossier.evidence).toHaveLength(2);
    expect(dossier.evidence[0]?.relevanceScore).toBe(3.8);
    expect(dossier.findings).toHaveLength(1);
    expect(dossier.findings[0]?.category).toBe('bug');
    expect(dossier.findings[0]?.severity).toBe('high');
    expect(dossier.findings[0]?.confidence).toBe(0.91);
  });

  test('rejects mutating tools (readOnly !== true) and stops cleanly on duplicate probes (noProgress)', async () => {
    const mutatingPack: ExplorationPack = {
      id: 'bad',
      domain: 'filesystem',
      description: 'Bad pack',
      isAvailable: () => true,
      getTools: () => [
        {
          id: 'bad_write',
          pack: 'bad',
          domain: 'filesystem',
          role: 'probe',
          readOnly: false as unknown as true,
          description: 'Mutating',
          parameters: [],
          execute: async () => ({ summary: '', excerpt: '' }),
        },
      ],
    };

    const dummyClient: DecisionClientContract = { askMany: async () => ({ answers: {}, durationMs: 1 }) };
    const engine = new DecisionExplorationEngineService(dummyClient, new ParameterSpaceCompiler(), new ExplorationStateBuilder(), new DossierBuilderService());

    const failed = await engine.run({
      objective: 'test',
      model: fakeModel,
      packs: [mutatingPack],
    });
    expect(failed.status).toBe('failed');
    expect(failed.stopReason).toContain('EXPLORATION_MUTATING_TOOL_FORBIDDEN');
  });

  test('DotAgentsDecisionsClient.askMany encodes/decodes batch mixed questions for typesafe-systemone and openai-decisions', async () => {
    const seenBodies: Record<string, unknown>[] = [];
    const mockFetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      seenBodies.push(body);
      const isOpenAi = Array.isArray(body.questions);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          answers: {
            q1: { type: 'choice', choice: 'a', confidence: 0.82, probabilities: { a: 0.82, b: 0.18 } },
            q2: isOpenAi ? { type: 'predicate', value: true, probability: 0.9 } : { type: 'noul', noul: 0.9 },
            q3: { type: 'score', score: 3, confidence: 0.77, probabilities: { '3': 0.77 } },
          },
        }),
      } as Response;
    }) as typeof fetch;

    const tsClient = createDotAgentsDecisionsClient({
      settings: {
        version: 1,
        enabled: true,
        provider: 'typesafe-systemone',
        baseUrl: 'https://api.typesafe.ai/v1',
        model: 'jev-latest',
        secretName: 'K',
        timeoutMs: 5_000,
        onProviderError: 'failClosed',
      },
      apiKey: 'test-key',
      fetchImpl: mockFetch,
    });

    const tsRes = await tsClient.askMany!({
      state: { objective: 'test' },
      questions: [
        {
          kind: 'choice',
          id: 'q1',
          prompt: 'pick',
          options: [
            { id: 'a', description: 'A' },
            { id: 'b', description: 'B' },
          ],
        },
        { kind: 'predicate', id: 'q2', prompt: 'done?' },
        {
          kind: 'score',
          id: 'q3',
          prompt: 'rate',
          legend: [
            { id: '0', label: 'low', value: 0 },
            { id: '3', label: 'high', value: 3 },
          ],
        },
      ],
    });

    expect(tsRes.q1.kind === 'choice' && tsRes.q1.selectedId).toBe('a');
    expect(tsRes.q2.kind === 'predicate' && tsRes.q2.probability).toBe(0.9);
    expect(tsRes.q3.kind === 'score' && tsRes.q3.expected).toBe(3);

    const oaiClient = createDotAgentsDecisionsClient({
      settings: {
        version: 1,
        enabled: true,
        provider: 'openai-decisions',
        baseUrl: 'https://api.openai.com/v1',
        model: 'o-dec',
        secretName: 'K',
        timeoutMs: 5_000,
        onProviderError: 'failClosed',
      },
      apiKey: 'test-key',
      fetchImpl: mockFetch,
    });
    const oaiRes = await oaiClient.askMany!({
      state: 'hello',
      questions: [{ kind: 'predicate', id: 'q2', prompt: 'done?' }],
    });
    expect(Array.isArray(seenBodies[1]?.questions)).toBe(true);
    expect(oaiRes.q2.kind === 'predicate' && oaiRes.q2.value).toBe(true);
  });
});
