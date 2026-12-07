import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { recordSkillPackageOutcome, withSkillStartupPhase } from '@/server/shared/helpers/skill-startup-observability';
import { SkillFileSyncService } from '../../domain/services/skill-file-sync.service';
import { reviewSkillMaterializationSources } from '../../domain/services/skill-memory-source-guard';
import { ensureSkillPackageRevisions, skillPackageRevision } from '../../domain/services/skill-package-revision';
import { QuerySkillsUseCase } from '../../domain/use-cases/query-skills.use-case';

@Injectable()
export class SkillsRegistry {
  constructor(
    @InjectPinoLogger(SkillsRegistry.name)
    private readonly logger: PinoLogger,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    @Optional() @Inject(SkillFileSyncService) private readonly fileSync?: SkillFileSyncService,
    @Optional() @InjectDataSource() private readonly db?: DataSource,
  ) {}

  async runBootstrap() {
    if (this.db && this.fileSync) {
      await withSkillStartupPhase(this.db, 'skill-revisions', () => ensureSkillPackageRevisions(this.db!));
      let cursor = '';
      while (true) {
        const rows = await withSkillStartupPhase(this.db, 'skill-catalog', () =>
          this.db!.query(
            'SELECT s.id,s.name,s.originProjectId,s.originCapabilityId,s.installationOrigin,r.token revision,(SELECT COUNT(*) FROM skill_file_entity f WHERE f.skillId=s.id) fileCount FROM skill_entity s JOIN skill_package_revision r ON r.skillId=s.id WHERE s.id>? ORDER BY s.id LIMIT 200',
            [cursor],
          ),
        );
        if (!rows.length) return;
        const review = await withSkillStartupPhase(this.db, 'skill-source-review', () =>
          reviewSkillMaterializationSources(
            this.db!,
            rows.map((row: { id: string }) => row.id),
          ),
        );
        for (const metadata of rows) {
          await withSkillStartupPhase(this.db, 'skill-materialization', async () => {
            try {
              const rebuilt = await this.fileSync!.syncIncrementalToFilesystem(metadata, review);
              recordSkillPackageOutcome(rebuilt ? 'rebuilt' : 'skipped');
            } catch {
              recordSkillPackageOutcome('failed');
              this.logger.warn({ skillId: metadata.id }, 'Skill package could not be materialized; review required');
            }
          });
          cursor = metadata.id;
        }
      }
    }

    const [allSkills, migrateError] = await this.querySkillsUseCase.execute({ includeInvalid: true });
    if (migrateError || !allSkills) throw migrateError ?? new Error('Skill registry snapshot unavailable');
    this.logger.info('Initializing skills registry');
    // SQLite remains the authority after changing the storage root. Materialize
    // complete packages for existing installations too, without importing legacy
    // disk contents or deleting the previous directory.
    const fileSync = this.fileSync;
    if (!fileSync) return;
    // Bound database work while the filesystem adapter retains its mutation queue.
    let nextIndex = 0;
    await Promise.all(
      Array.from({ length: Math.min(8, allSkills.length) }, async () => {
        while (nextIndex < allSkills.length) {
          const skill = allSkills[nextIndex++];
          try {
            const options = { reuseIdentical: true };
            if (skill.files?.length) await fileSync.syncSnapshotToFilesystem(skill, options);
            else await fileSync.syncToFilesystem(skill.id, options);
          } catch {
            this.logger.warn({ skillId: skill.id }, 'Skill package could not be materialized; review required');
          }
        }
      }),
    );
  }
}
