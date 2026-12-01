import type { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const ready = new WeakSet<DataSource>();
/** SQLite owns revision changes, including legacy/raw writers. No file content is read to compare versions. */
export async function ensureSkillPackageRevisions(db: DataSource): Promise<void> {
  if (db.options.type !== 'sqlite' || ready.has(db)) return;
  const installed = await runSerializedTransaction(db, async (manager) => {
    const tables = await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('skill_entity','skill_file_entity')");
    if (tables.length !== 2) return false;
    await manager.query(
      'CREATE TABLE IF NOT EXISTS skill_package_revision (skillId TEXT PRIMARY KEY REFERENCES skill_entity(id) ON DELETE CASCADE,token TEXT NOT NULL)',
    );
    await manager.query('INSERT OR IGNORE INTO skill_package_revision SELECT id,lower(hex(randomblob(16))) FROM skill_entity');
    await manager.query(
      'CREATE TRIGGER IF NOT EXISTS skill_package_insert AFTER INSERT ON skill_entity BEGIN INSERT OR REPLACE INTO skill_package_revision VALUES(NEW.id,lower(hex(randomblob(16)))); END',
    );
    for (const [name, event, ref] of [['insert', 'INSERT', 'NEW']] as const)
      await manager.query(
        `CREATE TRIGGER IF NOT EXISTS skill_package_file_${name} AFTER ${event} ON skill_file_entity BEGIN INSERT INTO skill_package_revision VALUES(${ref}.skillId,lower(hex(randomblob(16)))) ON CONFLICT(skillId) DO UPDATE SET token=excluded.token; END`,
      );
    await manager.query(
      'CREATE TRIGGER IF NOT EXISTS skill_package_file_delete AFTER DELETE ON skill_file_entity BEGIN UPDATE skill_package_revision SET token=lower(hex(randomblob(16))) WHERE skillId=OLD.skillId; END',
    );
    await manager.query(
      'CREATE TRIGGER IF NOT EXISTS skill_package_file_update AFTER UPDATE ON skill_file_entity WHEN OLD.content IS NOT NEW.content OR OLD.path IS NOT NEW.path OR OLD.skillId IS NOT NEW.skillId BEGIN INSERT INTO skill_package_revision VALUES(NEW.skillId,lower(hex(randomblob(16)))) ON CONFLICT(skillId) DO UPDATE SET token=excluded.token; UPDATE skill_package_revision SET token=lower(hex(randomblob(16))) WHERE skillId=OLD.skillId AND OLD.skillId IS NOT NEW.skillId; END',
    );
    return true;
  });
  if (installed) ready.add(db);
}
export async function skillPackageRevision(db: DataSource, id: string): Promise<string | undefined> {
  const [row] = await db.query('SELECT token FROM skill_package_revision WHERE skillId=?', [id]);
  return row?.token;
}
