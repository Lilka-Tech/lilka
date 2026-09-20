import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { normalizeResourceName, resolveUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { SkillEntity } from '../../domain/entities/skill.entity';
import { SkillMutationService } from '../../domain/services/skill-mutation.service';

@Injectable()
export class SkillScopeUniquenessMigration implements OnModuleInit {
  constructor(
    @Inject(DataSource) private readonly dataSource: DataSource,
    private readonly mutations: SkillMutationService,
  ) {}

  async onModuleInit(): Promise<void> {
    const table = await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='skill_entity'");
    if (table.length === 0) return;
    const skills = await this.dataSource.getRepository(SkillEntity).find({ order: { id: 'ASC' } });
    const scopes = new Map<string, SkillEntity[]>();
    for (const skill of skills) {
      const key = skill.originProjectId ?? '__global__';
      scopes.set(key, [...(scopes.get(key) ?? []), skill]);
    }
    for (const scopedSkills of scopes.values()) {
      const groups = new Map<string, SkillEntity[]>();
      for (const skill of scopedSkills) {
        const key = normalizeResourceName(skill.name);
        groups.set(key, [...(groups.get(key) ?? []), skill]);
      }
      const accepted = scopedSkills.map(({ id, name }) => ({ id, name }));
      for (const group of groups.values()) {
        for (const duplicate of group.slice(1)) {
          const nextName = resolveUniqueResourceName(duplicate.name, accepted, { excludedId: duplicate.id });
          await this.mutations.migrateConflictingName(duplicate.id, nextName);
          const index = accepted.findIndex((candidate) => candidate.id === duplicate.id);
          accepted[index] = { id: duplicate.id, name: nextName };
        }
      }
    }
    await this.dataSource.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "IDX_skill_entity_project_name" ON "skill_entity" ("originProjectId", lower(trim(name))) WHERE "originProjectId" IS NOT NULL',
    );
    await this.dataSource.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "IDX_skill_entity_global_name" ON "skill_entity" (lower(trim(name))) WHERE "originProjectId" IS NULL',
    );
  }
}
