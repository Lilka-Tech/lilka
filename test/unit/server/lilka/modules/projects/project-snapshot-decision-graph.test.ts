import { describe, expect, it } from 'bun:test';
import { AgentSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import { emptyDecisionGraphFallback } from '../../../../../utils/decision-graph.fixture';

describe('portable Agent snapshot decision graph', () => {
  it('round trips a valid DecisionGraphV1 through the strict Agent snapshot schema', () => {
    const graph = emptyDecisionGraphFallback();
    const parsed = AgentSnapshotSchema.parse({ ref: 'agent:sample', name: 'Sample', decisionGraph: graph });
    expect(parsed.decisionGraph).toEqual(graph);
    expect(AgentSnapshotSchema.parse(JSON.parse(JSON.stringify(parsed))).decisionGraph).toEqual(graph);
  });
});
