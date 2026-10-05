import type { DataSource } from 'typeorm';
/** A promoted procedure whose supporting evidence was deleted requires an
 * explicit reviewed correction before it can instruct another execution. */
export async function assertSkillMemorySources(db: DataSource, skillId: string) {
  const [table] = await db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='memory_skill_source_review'");
  if (!table) return;
  const [blocked] = await db.query('SELECT skill_id FROM memory_skill_source_review WHERE skill_id=?', [skillId]);
  if (blocked) throw new Error('Skill procedure requires review after supporting source deletion');
}
