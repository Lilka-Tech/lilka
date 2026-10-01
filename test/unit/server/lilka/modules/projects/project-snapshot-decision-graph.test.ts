import { describe, expect, it } from 'bun:test';
import { createSystemOneGraphPreset, type LegacyDecisionGraph } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { AgentSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

describe('portable Agent engine configuration', () => {
  it('keeps the System 1 default graph in the Agent snapshot', () => {
    const graph = createSystemOneGraphPreset();
    const parsed = AgentSnapshotSchema.parse({ ref: 'agent:laya', name: 'Laya', decisionGraph: graph });
    expect(parsed.decisionGraph).toEqual(graph);
    expect(AgentSnapshotSchema.parse(JSON.parse(JSON.stringify(parsed))).decisionGraph).toEqual(graph);
  });

  it('preserves explicit Action Surface configuration across portable snapshot serialization', () => {
    const actionSurface = { enabledProviders: ['filesystem', 'skills'], maxActions: 4, maxSteps: 3, providerTimeoutMs: 500 };
    const parsed = AgentSnapshotSchema.parse({ ref: 'agent:bounded', name: 'Bounded', actionSurface });
    expect(AgentSnapshotSchema.parse(JSON.parse(JSON.stringify(parsed))).actionSurface).toEqual(actionSurface);
    expect(AgentSnapshotSchema.safeParse({ ref: 'agent:invalid', name: 'Invalid', actionSurface: { maxActions: 80000 } }).success).toBe(false);
  });

  it('drops the retired decisionEngine field so a pre-Phase-E snapshot still parses under the strict schema', () => {
    const parsed = AgentSnapshotSchema.parse({
      ref: 'agent:legacy',
      name: 'Legacy',
      decisionGraph: createSystemOneGraphPreset(),
      // The Workshop Engine was removed in Phase D; this metadata is accepted-but-ignored.
      decisionEngine: { name: 'Legacy engine', description: 'Removed', revision: 3 },
    });
    expect('decisionEngine' in parsed).toBe(false);
    expect(parsed.decisionGraph).toEqual(createSystemOneGraphPreset());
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
    // The schema accepts it as a passthrough; conversion to single-Decision happens on apply.
    expect((parsed.decisionGraph as { nodes: unknown[] }).nodes).toHaveLength(3);
  });
});
