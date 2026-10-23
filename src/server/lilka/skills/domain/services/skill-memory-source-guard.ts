import { In, type DataSource } from 'typeorm';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
/** A promoted procedure whose supporting evidence was deleted requires an
 * explicit reviewed correction before it can instruct another execution. */
export async function assertSkillMemorySources(db: DataSource, skillId: string) {
  const review = await reviewSkillMaterializationSources(db, [skillId]);
  if (review.blocked.has(skillId)) throw new Error('Skill procedure requires review after supporting source deletion or revision');
}

export type SkillMaterializationReview = {
  db: DataSource;
  checked: ReadonlySet<string>;
  blocked: ReadonlySet<string>;
};
/** One bootstrap page, metadata only. Execution boundaries still revalidate individually. */
export async function reviewSkillMaterializationSources(db: DataSource, ids: string[]): Promise<SkillMaterializationReview> {
  const checked = new Set(ids),
    blocked = new Set<string>();
  if (!ids.length) return { db, checked, blocked };
  const names = new Set(
    (await db.query("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('memory_skill_source_review','skill_learning_sources')")).map(
      (row: { name: string }) => row.name,
    ),
  );
  const placeholders = ids.map(() => '?').join(',');
  if (names.has('memory_skill_source_review'))
    for (const row of await db.query(`SELECT skill_id FROM memory_skill_source_review WHERE skill_id IN (${placeholders})`, ids))
      blocked.add(row.skill_id);
  if (names.has('skill_learning_sources')) {
    const [size] = await db.query(
      `SELECT COALESCE(SUM(length(CAST(payload AS BLOB))),0) bytes FROM skill_learning_sources WHERE skill_id IN (${placeholders})`,
      ids,
    );
    if (Number(size.bytes) > 4 * 1024 * 1024) throw new Error('Skill source review metadata exceeds 4194304-byte page budget');
  }
  const bindings: Array<{ skill_id: string; payload: string }> = names.has('skill_learning_sources')
    ? await db.query(
        `SELECT skill_id,CASE WHEN length(CAST(payload AS BLOB))<=262144 THEN payload ELSE NULL END payload FROM skill_learning_sources WHERE skill_id IN (${placeholders})`,
        ids,
      )
    : [];
  const parsed = new Map<
    string,
    Array<{
      id: string;
      principalId: string;
      hash: string;
      projectId: string | null;
    }>
  >();
  for (const row of bindings) {
    try {
      const sources = JSON.parse(row.payload);
      if (
        !Array.isArray(sources) ||
        sources.length > 1024 ||
        !sources.every(
          (source) =>
            source &&
            typeof source.id === 'string' &&
            typeof source.principalId === 'string' &&
            typeof source.hash === 'string' &&
            (source.projectId === null || typeof source.projectId === 'string'),
        )
      )
        throw new Error('INVALID_SKILL_SOURCES');
      parsed.set(row.skill_id, sources);
    } catch {
      blocked.add(row.skill_id);
    }
  }
  const sourceIds = [...new Set([...parsed.values()].flatMap((sources) => sources.map((source) => source.id)))];
  const current = new Map<string, Pick<HistorySourceEntity, 'id' | 'principalId' | 'hash' | 'projectId' | 'state'>>();
  for (let offset = 0; offset < sourceIds.length; offset += 500) {
    const rows = await db.getRepository(HistorySourceEntity).find({
      where: { id: In(sourceIds.slice(offset, offset + 500)) },
      select: {
        id: true,
        principalId: true,
        hash: true,
        projectId: true,
        state: true,
      },
    });
    for (const row of rows) current.set(`${row.id}:${row.principalId}`, row);
  }
  for (const [id, sources] of parsed)
    for (const source of sources) {
      const row = current.get(`${source.id}:${source.principalId}`);
      if (!row || row.state !== 'available' || row.hash !== source.hash || row.projectId !== source.projectId) blocked.add(id);
    }
  return { db, checked, blocked };
}
