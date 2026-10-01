import { describe, expect, it } from 'bun:test';
import { SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

const graph = (): DecisionGraphV1 => ({
  version: 1,
  revision: 7,
  entryNodeId: 'decision',
  maxSteps: 8,
  maxProviderCalls: 4,
  nodes: [
    {
      id: 'decision',
      kind: 'decision',
      prompt: 'Choose',
      enabled: true,
      order: 0,
      questions: [
        {
          id: 'route',
          kind: 'choice',
          prompt: 'Route?',
          options: [
            { id: 'yes', description: 'Yes' },
            { id: 'no', description: 'No' },
          ],
          sources: [],
        },
      ],
      assembly: {
        routes: [
          { id: 'yes', when: [{ kind: 'choiceIs', questionId: 'route', optionId: 'yes' }], to: 'yes' },
          { id: 'no', when: [{ kind: 'choiceIs', questionId: 'route', optionId: 'no' }], to: 'no' },
        ],
      },
    },
    { id: 'yes', kind: 'terminal', result: 'completed', reason: 'Approved' },
    { id: 'no', kind: 'terminal', result: 'blocked', reason: 'Denied' },
  ],
  edges: [
    { id: 'yes', from: 'decision', port: 'route:yes', to: 'yes', priority: 0, enabled: true },
    { id: 'no', from: 'decision', port: 'route:no', to: 'no', priority: 0, enabled: true },
    { id: 'error', from: 'decision', port: 'error', to: 'no', priority: 1, enabled: true },
    { id: 'abstain', from: 'decision', port: 'abstain', to: 'no', priority: 1, enabled: true },
  ],
  defaultResponses: [],
});
const run = async (config: DecisionGraphV1, response: unknown) => {
  const chunks = [];
  const stream = new SystemOneEngineAdapter().run({
    model: 'jev',
    engineId: 'configured-engine',
    graph: config,
    userMessages: ['Assess'],
    defaultResponses: [],
    resolveTools: async () => ({}),
    choice: async () => response,
  });
  let next = await stream.next();
  while (!next.done) {
    chunks.push(next.value);
    next = await stream.next();
  }
  return { result: next.value, chunks };
};
describe('Configured System 1 Action Surface decision routing', () => {
  it('routes a configured choice to its terminal and preserves graph revision and engine', async () => {
    const { result } = await run(graph(), { answers: { route: { type: 'choice', choice: 'yes' } } });
    expect(result.text).toBe('Approved');
    expect(result.providerMetadata?.graphRevision).toBe(7);
    expect(result.providerMetadata?.graphEngine).toBe('configured-engine');
  });
  it('takes the configured negative route', async () => {
    expect((await run(graph(), { answers: { route: { type: 'choice', choice: 'no' } } })).result.text).toBe('Denied');
  });
  it('routes malformed choice responses to the error terminal', async () => {
    expect((await run(graph(), { answers: { route: { type: 'choice', choice: 'unknown' } } })).result.text).toBe('Denied');
  });
  it('routes abstention explicitly', async () => {
    expect((await run(graph(), { answers: {} })).result.text).toBe('Denied');
  });
  it('does not restore a route deleted by the user', async () => {
    const config = graph();
    config.edges = config.edges.filter((edge) => edge.port !== 'route:yes');
    const { result } = await run(config, { answers: { route: { type: 'choice', choice: 'yes' } } });
    expect(result.text).not.toBe('Approved');
  });
  it('rejects raw legacy tool nodes instead of bypassing the Action Surface', async () => {
    const config = graph();
    config.nodes.push({ id: 'legacy', kind: 'tool', toolId: 'deploy', argumentSource: 'fixed' });
    await expect(run(config, {})).rejects.toThrow('ACTION_GRAPH_MIGRATION_REQUIRED');
  });
  for (const kind of ['score', 'noul'] as const)
    it(`rejects ${kind} as a competing decision primitive`, async () => {
      const config = graph();
      const decision = config.nodes[0]!;
      if (decision.kind !== 'decision') throw new Error('fixture');
      decision.questions =
        kind === 'score' ? [{ id: 'risk', kind: 'score', prompt: 'Risk?', legend: [] }] : [{ id: 'risk', kind: 'noul', prompt: 'Risk?', threshold: 0.8 }];
      await expect(run(config, {})).rejects.toThrow('ACTION_DECISION_CHOICE_REQUIRED');
    });
});
