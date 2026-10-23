import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const KNOWLEDGE_LAB_PROJECT_FK_MIGRATION = '202609040002-knowledge-lab-project-foreign-key';

/** Upgrade legacy tables without deleting children while SQLite rebuilds their parent. */
@Injectable()
export class KnowledgeLabProjectOwnershipMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, () => this.migrate());
  }

  private async migrate(): Promise<void> {
    const [table] = await this.dataSource.query("SELECT sql FROM sqlite_master WHERE type='table' AND name='knowledge_lab_entity'");
    if (!table) return;
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id=?', [KNOWLEDGE_LAB_PROJECT_FK_MIGRATION]);
    if (applied.length) return;
    const [{ count }] = await this.dataSource.query(`SELECT COUNT(*) AS count FROM knowledge_lab_entity l
      LEFT JOIN project_entity p ON p.id=l.projectId WHERE p.id IS NULL`);
    if (count) throw new Error(`Knowledge ownership migration blocked: ${count} lab(s) require an existing project; no data was changed.`);
    const foreignKeys = await this.dataSource.query('PRAGMA foreign_key_list(knowledge_lab_entity)');
    if (
      foreignKeys.some(
        (key: { from: string; table: string; on_delete: string }) => key.from === 'projectId' && key.table === 'project_entity' && key.on_delete === 'CASCADE',
      )
    ) {
      await runSerializedTransaction(this.dataSource, (manager) => this.markApplied(manager));
      return;
    }
    if (foreignKeys.some((key: { from: string }) => key.from === 'projectId'))
      throw new Error('Knowledge Lab has an incompatible project foreign key; explicit schema repair is required.');
    const definitions = await this.dataSource.query(
      "SELECT sql FROM sqlite_master WHERE tbl_name='knowledge_lab_entity' AND type IN ('index','trigger') AND sql IS NOT NULL",
    );
    const columns = await this.dataSource.query('PRAGMA table_info(knowledge_lab_entity)');
    const quotedColumns = columns.map((column: { name: string }) => `"${column.name.replaceAll('"', '""')}"`).join(',');
    const body = String(table.sql).slice(String(table.sql).indexOf('('), String(table.sql).lastIndexOf(')'));
    const replacement = `CREATE TABLE "knowledge_lab_entity_fk_next" ${body}, FOREIGN KEY ("projectId") REFERENCES "project_entity"("id") ON DELETE CASCADE)`;
    const [{ foreign_keys: enforcement }] = await this.dataSource.query('PRAGMA foreign_keys');
    // SQLite ignores foreign_keys changes inside a transaction. Hold the write slot
    // across disable/rebuild/restore; otherwise DROP TABLE would cascade existing children.
    await this.dataSource.query('PRAGMA foreign_keys=OFF');
    try {
      await runSerializedTransaction(this.dataSource, async (manager) => {
        await manager.query(replacement);
        await manager.query(`INSERT INTO knowledge_lab_entity_fk_next (${quotedColumns}) SELECT ${quotedColumns} FROM knowledge_lab_entity`);
        await manager.query('DROP TABLE knowledge_lab_entity');
        await manager.query('ALTER TABLE knowledge_lab_entity_fk_next RENAME TO knowledge_lab_entity');
        for (const definition of definitions) await manager.query(definition.sql);
        const violations = await manager.query('PRAGMA foreign_key_check(knowledge_lab_entity)');
        if (violations.length) throw new Error('Knowledge ownership migration failed its foreign key check.');
        await this.markApplied(manager);
      });
    } finally {
      await this.dataSource.query(`PRAGMA foreign_keys=${enforcement ? 'ON' : 'OFF'}`);
    }
  }

  private async markApplied(manager: EntityManager): Promise<void> {
    await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      KNOWLEDGE_LAB_PROJECT_FK_MIGRATION,
      JSON.stringify({ table: 'knowledge_lab_entity', ownership: 'project', onDelete: 'CASCADE' }),
    ]);
  }
}
