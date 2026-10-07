import type { EntityManager } from 'typeorm';
export type SkillLearningProvenance = { principalId: string; projectId: string; sourceHashes: Record<string, string> };
/** Written within the same package mutation transaction, before it becomes usable. */
export async function bindSkillLearningSources(manager: EntityManager, skillId: string, provenance?: SkillLearningProvenance) {
  if (!provenance) return;
  await manager.query('CREATE TABLE IF NOT EXISTS skill_learning_sources (skill_id TEXT PRIMARY KEY,payload TEXT NOT NULL)');
  const [prior] = await manager.query('SELECT payload FROM skill_learning_sources WHERE skill_id=?', [skillId]);
  const sources = new Map<string, { id: string; hash: string; principalId: string; projectId: string }>();
  for (const source of prior ? JSON.parse(prior.payload) : []) sources.set(`${source.principalId}:${source.id}`, source);
  for (const [id, hash] of Object.entries(provenance.sourceHashes))
    sources.set(`${provenance.principalId}:${id}`, { id, hash, principalId: provenance.principalId, projectId: provenance.projectId });
  await manager.query('INSERT INTO skill_learning_sources VALUES (?,?) ON CONFLICT(skill_id) DO UPDATE SET payload=excluded.payload', [
    skillId,
    JSON.stringify([...sources.values()]),
  ]);
}
