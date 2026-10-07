import type { DataSource } from 'typeorm';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
/** A promoted procedure whose supporting evidence was deleted requires an
 * explicit reviewed correction before it can instruct another execution. */
export async function assertSkillMemorySources(db: DataSource, skillId: string) {
  const [table] = await db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='memory_skill_source_review'");
  const [bindingsTable] = await db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='skill_learning_sources'");
  if (bindingsTable) {
    const [bindings] = await db.query('SELECT payload FROM skill_learning_sources WHERE skill_id=?', [skillId]);
    for (const source of bindings ? JSON.parse(bindings.payload) : []) {
      const current = await db.getRepository(HistorySourceEntity).findOneBy({ id: source.id, principalId: source.principalId, state: 'available' });
      if (!current || current.hash !== source.hash || current.projectId !== source.projectId)
        throw new Error('Skill procedure requires review after supporting source deletion or revision');
    }
  }
  if (!table) return;
  const [blocked] = await db.query('SELECT skill_id FROM memory_skill_source_review WHERE skill_id=?', [skillId]);
  if (blocked) throw new Error('Skill procedure requires review after supporting source deletion');
}
