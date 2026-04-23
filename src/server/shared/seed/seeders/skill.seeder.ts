import { Injectable, Logger } from '@nestjs/common';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { SKILL_FIXTURES } from '../fixtures/skills.fixture';
import type { Seeder } from '../seed.types';

/**
 * Semente skills padrão do seed demo.
 *
 * Idempotência: checa por `name` (único no domínio) via `QuerySkillByNameUseCase`.
 * Se já existir, skip; senão, cria via `CreateSkillUseCase`.
 */
@Injectable()
export class SkillSeeder implements Seeder {
  readonly name = 'SkillSeeder';
  readonly scope = 'skills' as const;
  private readonly logger = new Logger(SkillSeeder.name);

  constructor(
    private readonly querySkillByName: QuerySkillByNameUseCase,
    private readonly createSkill: CreateSkillUseCase,
  ) {}

  async run(): Promise<void> {
    for (const fixture of SKILL_FIXTURES) {
      const existing = await this.querySkillByName.execute(fixture.name);
      if (existing) {
        this.logger.log(`skip: skill "${fixture.name}" already exists`);
        continue;
      }

      await this.createSkill.execute({
        name: fixture.name,
        description: fixture.description,
      });
      this.logger.log(`created skill "${fixture.name}"`);
    }
  }

  async clear(): Promise<void> {
    // Demo-ready seed: clear é best-effort. No-op — use ferramentas de DB.
    const names = SKILL_FIXTURES.map((f) => f.name).join(', ');
    this.logger.warn(`clear() no-op for SkillSeeder (would affect: ${names}). Use DB tools.`);
  }
}
