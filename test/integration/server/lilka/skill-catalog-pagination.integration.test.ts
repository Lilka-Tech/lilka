import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { querySkillCatalogPage } from '@/server/lilka/skills/inbound/queries/query-skill-catalog-page';
import { createLilkaSqliteDataSource } from '../../../shared/lilka-sqlite-test-db';

it('pages metadata without selecting file contents and traverses invalid rows without losing later skills', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const projectId = randomUUID();
    const ids = Array.from({ length: 5 }, () => randomUUID()).sort();
    for (const [index, id] of ids.entries()) {
      await db
        .getRepository(SkillEntity)
        .save({ id, name: index < 2 ? 'x' : `Skill ${index}`, description: 'Catalog description', originProjectId: projectId });
      await db.getRepository(SkillFileEntity).save({ path: 'SKILL.md', content: 'PRIVATE_BODY'.repeat(10000), skill: { id } });
    }
    const queries: string[] = [];
    const original = db.logger.logQuery.bind(db.logger);
    db.logger.logQuery = (sql, ...args) => {
      queries.push(sql);
      original(sql, ...args);
    };
    const first = await querySkillCatalogPage(db, { limit: 2 });
    expect(first.items).toEqual([]);
    expect(first.nextCursor).toBe(ids[1]);
    const second = await querySkillCatalogPage(db, { limit: 2, cursor: first.nextCursor });
    const third = await querySkillCatalogPage(db, { limit: 2, cursor: second.nextCursor });
    expect([...second.items, ...third.items].map((item) => item.id)).toEqual(ids.slice(2));
    expect(second.items[0]).toMatchObject({ projectId, fileCount: 1, editable: true });
    expect(third.nextCursor).toBeNull();
    expect(JSON.stringify(second)).not.toContain('PRIVATE_BODY');
    expect(second.items[0]).not.toHaveProperty('files');
    expect(queries.filter((sql) => /SELECT/i.test(sql)).every((sql) => !/content|promptTemplate/.test(sql))).toBe(true);
    expect(await querySkillCatalogPage(db, { cursor: ids[4], limit: 2 })).toEqual({ items: [], nextCursor: null });
  } finally {
    await db.destroy();
  }
});
