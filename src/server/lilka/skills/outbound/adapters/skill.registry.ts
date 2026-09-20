import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { CreateSkillFileUseCase } from '../../domain/use-cases/create-skill-file.use-case';
import { QuerySkillsUseCase } from '../../domain/use-cases/query-skills.use-case';

@Injectable()
export class SkillsRegistry {
  constructor(
    @InjectPinoLogger(SkillsRegistry.name)
    private readonly logger: PinoLogger,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    private readonly createSkillFileUseCase: CreateSkillFileUseCase,
  ) {}

  async runBootstrap() {
    const [allSkills, migrateError] = await this.querySkillsUseCase.execute({ includeInvalid: true });
    if (migrateError || !allSkills?.some((skill) => !skill.files?.length)) return;
    this.logger.info('Initializing skills registry');
    await this.migrateExistingSkills(allSkills);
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
