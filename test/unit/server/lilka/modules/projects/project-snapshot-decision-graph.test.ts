import { describe, expect, it } from 'bun:test';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { AgentSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

describe('portable Agent engine configuration', () => {
  it('keeps the System 1 default graph in the Agent snapshot', () => {
    const graph = createSystemOneGraphPreset();
    const parsed = AgentSnapshotSchema.parse({ ref: 'agent:laya', name: 'Laya', decisionGraph: graph });
    expect(parsed.decisionGraph).toEqual(graph);
    expect(AgentSnapshotSchema.parse(JSON.parse(JSON.stringify(parsed))).decisionGraph).toEqual(graph);
  });
});
