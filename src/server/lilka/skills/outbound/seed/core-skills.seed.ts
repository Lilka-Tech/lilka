import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, In, IsNull } from 'typeorm';
import { SkillEntity } from '../../domain/entities/skill.entity';
import { CreateSkillUseCase } from '../../domain/use-cases/create-skill.use-case';
import { CreateSkillFileUseCase } from '../../domain/use-cases/create-skill-file.use-case';
import { DeleteSkillUseCase } from '../../domain/use-cases/delete-skill.use-case';
import { QuerySkillByNameUseCase } from '../../domain/use-cases/query-skill-by-name.use-case';
import { UpdateSkillUseCase } from '../../domain/use-cases/update-skill.use-case';
import { UpdateSkillFileUseCase } from '../../domain/use-cases/update-skill-file.use-case';
import { LILKA_HARNESS_ENGINEER_SKILL } from './harness-engineer.skill';
import {
  LILKA_STATION_IMPLEMENTER_SKILL_NAME,
  LILKA_STATION_PLANNER_SKILL_NAME,
  LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
  LILKA_STATION_VALIDATOR_SKILL_NAME,
  LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME,
  STATION_SKILL_DEFINITIONS,
} from './station-skills.seed';

export {
  LILKA_STATION_IMPLEMENTER_SKILL_NAME,
  LILKA_STATION_PLANNER_SKILL_NAME,
  LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
  LILKA_STATION_VALIDATOR_SKILL_NAME,
  LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME,
};

type CoreSkillDefinition = {
  name: string;
  description: string;
  content: string;
};

export const LILKA_HARNESS_ENGINEER_SKILL_NAME = 'Lilka Harness Engineer';

export const RETIRED_CORE_SKILL_NAMES = [
  'Lilka Memory Expert',
  'Lilka Agent & Agency Architect',
  'Lilka Work Browser',
  'Lilka Workspace Manager',
  'Lilka Station Spec Analyst',
] as const;

export const CORE_SKILL_DEFINITIONS: CoreSkillDefinition[] = [
  {
    name: LILKA_HARNESS_ENGINEER_SKILL_NAME,
    description:
      'Authoritative operational guide to Lilka resources: workspace configuration, agents, Lines, TypeScript Hook Packs, triggers, scheduled continuation, native memory, skills, MCPs, Marketplace packages, and context assembly.',
    content: LILKA_HARNESS_ENGINEER_SKILL,
  },
  ...STATION_SKILL_DEFINITIONS,
];

/** Core skills automatically attached to `lilkagent` (excludes station-only skills to keep Step-1 lean). */
export const LILKAGENT_CORE_SKILL_DEFINITIONS: readonly CoreSkillDefinition[] = CORE_SKILL_DEFINITIONS.filter(
  (definition) => definition.name === LILKA_HARNESS_ENGINEER_SKILL_NAME,
);

@Injectable()
export class CoreSkillsSeed {
  constructor(
    @InjectPinoLogger(CoreSkillsSeed.name)
    private readonly logger: PinoLogger,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly updateSkillUseCase: UpdateSkillUseCase,
    private readonly createSkillFileUseCase: CreateSkillFileUseCase,
    private readonly updateSkillFileUseCase: UpdateSkillFileUseCase,
    private readonly querySkillByNameUseCase: QuerySkillByNameUseCase,
    @Optional() private readonly deleteSkillUseCase?: DeleteSkillUseCase,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async runBootstrap() {
    for (const definition of CORE_SKILL_DEFINITIONS) {
      await this.upsertCoreSkill(definition);
    }
    await this.cleanupRetiredCoreSkills();
  }

  private async upsertCoreSkill(definition: CoreSkillDefinition): Promise<void> {
    const existing = await this.querySkillByNameUseCase.execute(definition.name, null, true);
    if (!existing) {
      this.logger.info(`Seeding skill: ${definition.name}`);
      const [, error] = await this.createSkillUseCase.execute({
        installationOrigin: 'system',
        name: definition.name,
        description: definition.description,
        content: definition.content,
      });
      if (error) throw error;
      return;
    }

    if (existing.installationOrigin !== 'system' || existing.description !== definition.description) {
      const [, error] = await this.updateSkillUseCase.execute({
        id: existing.id,
        installationOrigin: 'system',
        description: definition.description,
      });
      if (error) throw error;
    }

    const skillFile = existing.files?.find((file) => file.path === 'SKILL.md');
    if (!skillFile) {
      await this.createSkillFileUseCase.execute({
        skillId: existing.id,
        path: 'SKILL.md',
        content: definition.content,
      });
      return;
    }

    if (skillFile.content !== definition.content) {
      await this.updateSkillFileUseCase.execute({
        id: skillFile.id,
        content: definition.content,
      });
    }
  }

  private async cleanupRetiredCoreSkills(): Promise<void> {
    if (!this.dataSource?.isInitialized || !this.deleteSkillUseCase) return;
    const retired = await this.dataSource.getRepository(SkillEntity).find({
      where: {
        installationOrigin: 'system',
        originCapabilityId: IsNull(),
        name: In([...RETIRED_CORE_SKILL_NAMES]),
      },
      select: { id: true, name: true },
    });
    for (const skill of retired) {
      try {
        await this.dataSource.query('DELETE FROM tool_call_permission WHERE skillId = ?', [skill.id]);
        await this.deleteSkillUseCase.execute(skill.id);
        this.logger.info(`Removed retired core skill: ${skill.name} (${skill.id})`);
      } catch (error) {
        this.logger.warn(
          { skillId: skill.id, skillName: skill.name, error: error instanceof Error ? error.message : String(error) },
          'Failed to clean up retired core skill',
        );
      }
    }
  }
}
