import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { SkillInstallationOriginMigration } from '@/server/lilka/skills/outbound/seed/skill-installation-origin.migration';

it('upgrades legacy skills idempotently without guessing provenance or changing identity', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await db.query('CREATE TABLE skill_entity (id text PRIMARY KEY, name text, originProjectId text, groupId text)');
    await db.query("INSERT INTO skill_entity VALUES ('skill-1','System-looking name','project-a','group-a')");
    const migration = new SkillInstallationOriginMigration(db);
    await migration.onModuleInit();
    await migration.onModuleInit();
    expect(await db.query('SELECT * FROM skill_entity')).toEqual([
      {
        id: 'skill-1',
        name: 'System-looking name',
        originProjectId: 'project-a',
        groupId: 'group-a',
        installationOrigin: 'local',
        clonedFromSkillId: null,
        clonedFromVersion: null,
        clonedAt: null,
      },
    ]);
    await db.query('CREATE TABLE marketplace_installation (artifactType text, target text)');
    await db.query('INSERT INTO marketplace_installation VALUES (?, ?)', ['skill', JSON.stringify({ skillId: 'skill-1' })]);
    await migration.onModuleInit();
    expect((await db.query('SELECT installationOrigin FROM skill_entity'))[0].installationOrigin).toBe('downloaded');
  } finally {
    await db.destroy();
  }
});
