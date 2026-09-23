import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { DecisionEngineEntity } from '@/server/lilka/agents/domain/entities/decision-engine.entity';
import { ensurePortableDecisionEngine } from '@/server/lilka/agents/domain/services/ensure-portable-decision-engine';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';

it('reconstructs a portable Engine, reuses identical imports and isolates name conflicts', async () => {
  const database = new DataSource({ type: 'sqlite', database: ':memory:', entities: [DecisionEngineEntity], synchronize: true });
  await database.initialize();
  try {
    const graph = createSystemOneGraphPreset();
    const metadata = { name: 'Shared Engine', description: 'Portable choice loop', revision: 3 };
    const first = await ensurePortableDecisionEngine(database.getRepository(DecisionEngineEntity), 'project-a', metadata, graph);
    expect(await ensurePortableDecisionEngine(database.getRepository(DecisionEngineEntity), 'project-a', metadata, graph)).toBe(first);
    const changed = { ...graph, maxSteps: 9 };
    const second = await ensurePortableDecisionEngine(database.getRepository(DecisionEngineEntity), 'project-a', metadata, changed);
    expect(second).not.toBe(first);
    expect(await ensurePortableDecisionEngine(database.getRepository(DecisionEngineEntity), 'project-a', metadata, changed)).toBe(second);
    expect(await ensurePortableDecisionEngine(database.getRepository(DecisionEngineEntity), 'project-b', metadata, graph)).not.toBe(first);
    expect((await database.getRepository(DecisionEngineEntity).findOneByOrFail({ id: second })).graph.maxSteps).toBe(9);
    await expect(ensurePortableDecisionEngine(database.getRepository(DecisionEngineEntity), 'project-a', { ...metadata, name: '' }, graph)).rejects.toThrow();
  } finally {
    await database.destroy();
  }
});
