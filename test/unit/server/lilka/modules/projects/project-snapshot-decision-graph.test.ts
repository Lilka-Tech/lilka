import { describe, expect, it } from 'bun:test';
import { AgentSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import { emptyDecisionGraphFallback, type LegacyDecisionGraph } from '@/server/shared/types/decision-graph-legacy';

describe('portable Agent snapshot (legacy decision graph)', () => {
  it('keeps a legacy decision graph in the Agent snapshot for retrocompat read', () => {
    const graph = emptyDecisionGraphFallback();
    const parsed = AgentSnapshotSchema.parse({ ref: 'agent:sample', name: 'Sample', decisionGraph: graph });
    expect(parsed.decisionGraph).toEqual(graph);
    expect(AgentSnapshotSchema.parse(JSON.parse(JSON.stringify(parsed))).decisionGraph).toEqual(graph);
  });

  it('drops the retired decisionEngine field so a pre-Phase-E snapshot still parses under the strict schema', () => {
    const parsed = AgentSnapshotSchema.parse({
      ref: 'agent:legacy',
      name: 'Legacy',
      decisionGraph: emptyDecisionGraphFallback(),
      decisionEngine: { name: 'Legacy engine', description: 'Removed', revision: 3 },
    });
    expect('decisionEngine' in parsed).toBe(false);
    expect(parsed.decisionGraph).toEqual(emptyDecisionGraphFallback());
  });

  it('accepts a pre-Phase-A legacy multi-node graph as a passthrough object (converted on apply)', () => {
    const legacyGraph: LegacyDecisionGraph = {
      version: 1,
      revision: 1,
      entryNodeId: 'ask',
      maxSteps: 12,
      maxProviderCalls: 48,
      defaultResponses: [],
      nodes: [
        { id: 'ask', kind: 'choice', prompt: 'Proceed?', enabled: true, order: 0, options: [{ id: 'yes', description: 'Yes' }], sources: [] },
        { id: 'run', kind: 'tool', toolId: 'search', argumentSource: 'fixed' },
        { id: 'end', kind: 'terminal', result: 'completed' },
      ],
    };
    const parsed = AgentSnapshotSchema.parse({ ref: 'agent:legacy-graph', name: 'LegacyGraph', decisionGraph: legacyGraph });
    expect((parsed.decisionGraph as { nodes: unknown[] }).nodes).toHaveLength(3);
  });
});
