import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { SkillFileSyncService } from '../../domain/services/skill-file-sync.service';
import { CreateSkillFileUseCase } from '../../domain/use-cases/create-skill-file.use-case';
import { QuerySkillsUseCase } from '../../domain/use-cases/query-skills.use-case';

@Injectable()
export class SkillsRegistry {
  constructor(
    @InjectPinoLogger(SkillsRegistry.name)
    private readonly logger: PinoLogger,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    private readonly createSkillFileUseCase: CreateSkillFileUseCase,
    @Optional() @Inject(SkillFileSyncService) private readonly fileSync?: SkillFileSyncService,
  ) {}

  async runBootstrap() {
    const [allSkills, migrateError] = await this.querySkillsUseCase.execute({ includeInvalid: true });
    if (migrateError || !allSkills) throw migrateError ?? new Error('Skill registry snapshot unavailable');
    this.logger.info('Initializing skills registry');
    if (allSkills.some((skill) => !skill.files?.length)) await this.migrateExistingSkills(allSkills);
    // SQLite remains the authority after changing the storage root. Materialize
    // complete packages for existing installations too, without importing legacy
    // disk contents or deleting the previous directory.
    const fileSync = this.fileSync;
    if (!fileSync) return;
    // Bound database work while the filesystem adapter retains its mutation queue.
    let nextIndex = 0;
    await Promise.all(Array.from({ length: Math.min(8, allSkills.length) }, async () => {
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
    }));
  }

  /**
   * @deprecated Legacy migration: creates SkillFileEntity records for skills
   * that still only have data in the deprecated `promptTemplate` column.
   * Safe to remove once all skills have been migrated to SkillFileEntity.
   */
  private async migrateExistingSkills(allSkills: NonNullable<Awaited<ReturnType<QuerySkillsUseCase['execute']>>[0]>) {
    let migrated = 0;
    for (const skill of allSkills) {
      if (!skill.files || skill.files.length === 0) {
        await this.createSkillFileUseCase.execute({
          skillId: skill.id,
          path: 'SKILL.md',
          content: skill.promptTemplate || '',
        });
        await this.createSkillFileUseCase.execute({
          skillId: skill.id,
          path: 'manifest.json',
          content: JSON.stringify(
            {
              name: skill.name,
              description: skill.description,
              scripts: [],
            },
            null,
            2,
          ),
        });
        migrated++;
      }
    }
    if (migrated > 0) {
      this.logger.warn(`Migrated ${migrated} skill(s) from deprecated promptTemplate column to SkillFileEntity`);
    }
  }
}
