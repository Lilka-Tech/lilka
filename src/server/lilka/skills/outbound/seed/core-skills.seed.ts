import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, In, IsNull } from 'typeorm';
import { normalizeResourceName } from '@/server/shared/domain/resource-name-uniqueness';
import { SkillEntity } from '../../domain/entities/skill.entity';
import { CreateSkillUseCase } from '../../domain/use-cases/create-skill.use-case';
import { CreateSkillFileUseCase } from '../../domain/use-cases/create-skill-file.use-case';
import { DeleteSkillUseCase } from '../../domain/use-cases/delete-skill.use-case';
import { QuerySkillByNameUseCase } from '../../domain/use-cases/query-skill-by-name.use-case';
import { UpdateSkillUseCase } from '../../domain/use-cases/update-skill.use-case';
import { UpdateSkillFileUseCase } from '../../domain/use-cases/update-skill-file.use-case';
import { LILKA_HARNESS_ENGINEER_SKILL } from './harness-engineer.skill';
import { SPECIALIST_SKILL_DEFINITIONS } from './specialist-skills.seed';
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

export const LILKA_SPECIALIST_SKILL_NAMES: readonly string[] = SPECIALIST_SKILL_DEFINITIONS.map(({ name }) => name);

export const RETIRED_CORE_SKILL_NAMES = ['Lilka Agent & Agency Architect', 'Lilka Workspace Manager', 'Lilka Station Spec Analyst'] as const;

export const CORE_SKILL_DEFINITIONS: CoreSkillDefinition[] = [
  {
    name: LILKA_HARNESS_ENGINEER_SKILL_NAME,
    description:
      'Use when configuring Lilka workspaces, agents or Line stations, choosing tools, memory, skills and hooks, or diagnosing their runtime context.',
    content: LILKA_HARNESS_ENGINEER_SKILL,
  },
  ...SPECIALIST_SKILL_DEFINITIONS,
  ...STATION_SKILL_DEFINITIONS,
];

/** Specialists and station skills are available on demand, not part of the generalist's initial context. */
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
    // Global names are unique across origins, including case and whitespace variants.
    const reserved = await this.reservedGlobalNames();
    for (const definition of CORE_SKILL_DEFINITIONS) {
      if (reserved.has(normalizeResourceName(definition.name))) {
        this.logger.warn(`Skipping core skill with an existing non-template name: ${definition.name}`);
        continue;
      }
      await this.upsertCoreSkill(definition);
    }
    await this.cleanupRetiredCoreSkills();
  }

  private async reservedGlobalNames(): Promise<Set<string>> {
    if (!this.dataSource?.isInitialized) return new Set();
    const globals = await this.dataSource.getRepository(SkillEntity).find({
      where: { originProjectId: IsNull() },
      select: { name: true, installationOrigin: true, originCapabilityId: true, clonedFromSkillId: true },
    });
    return new Set(
      globals
        .filter((skill) => skill.installationOrigin !== 'system' || skill.originCapabilityId || skill.clonedFromSkillId)
        .map((skill) => normalizeResourceName(skill.name)),
    );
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

    if (existing.description !== definition.description) {
      const [, error] = await this.updateSkillUseCase.execute({
        id: existing.id,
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
        originProjectId: IsNull(),
        clonedFromSkillId: IsNull(),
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
