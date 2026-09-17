import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class SkillInstallationOriginMigration implements OnModuleInit {
  constructor(@Inject(DataSource) private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, () =>
      this.dataSource.transaction(async (manager) => {
        const columns: Array<{ name: string }> = await manager.query('PRAGMA table_info(skill_entity)');
        if (columns.length && !columns.some((column) => column.name === 'installationOrigin')) {
          await manager.query("ALTER TABLE skill_entity ADD COLUMN installationOrigin varchar NOT NULL DEFAULT 'local'");
        }
        if (columns.length && !columns.some((column) => column.name === 'clonedFromSkillId'))
          await manager.query('ALTER TABLE skill_entity ADD COLUMN clonedFromSkillId uuid');
        if (columns.length && !columns.some((column) => column.name === 'clonedFromVersion'))
          await manager.query('ALTER TABLE skill_entity ADD COLUMN clonedFromVersion varchar');
        if (columns.length && !columns.some((column) => column.name === 'clonedAt'))
          await manager.query('ALTER TABLE skill_entity ADD COLUMN clonedAt datetime');
        if (columns.length && (await manager.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'marketplace_installation'")).length) {
          const records: Array<{ target: string | null }> = await manager.query("SELECT target FROM marketplace_installation WHERE artifactType = 'skill'");
          for (const record of records) {
            let target: { skillId?: unknown } | null = null;
            try {
              target = record.target ? JSON.parse(record.target) : null;
            } catch {
              continue;
            }
            if (typeof target?.skillId === 'string')
              await manager.query("UPDATE skill_entity SET installationOrigin = 'downloaded' WHERE id = ? AND installationOrigin = 'local'", [target.skillId]);
          }
        }
        // Unknown historical provenance stays local; only a recorded installed ID
        // or the seed/install path establishes origin, never a display name.
      }),
    );
  }
}
