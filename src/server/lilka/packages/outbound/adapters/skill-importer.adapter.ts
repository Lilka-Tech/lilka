import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import type { PackageSkill } from '@/server/lilka/packages/domain/types/package.types';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { SkillFilePathPolicy } from '@/server/lilka/skills/domain/services/skill-file-path.policy';
import { SkillImporterContract } from '../../domain/contracts/skill-importer.contract';
import type { TransactionContext } from '../../domain/contracts/transaction-context.type';
import { NameResolverService } from '../../domain/services/name-resolver.service';

@Injectable()
export class SkillImporterAdapter implements SkillImporterContract {
  constructor(
    @InjectPinoLogger(SkillImporterAdapter.name)
    private readonly logger: PinoLogger,
    private readonly nameResolver: NameResolverService,
  ) {}

  async importSkill(skill: PackageSkill, ctx: TransactionContext): Promise<{ id: string }> {
    this.logger.info(`input=${JSON.stringify({ name: skill.name })}`);
    const skillRepo = ctx.getRepository(SkillEntity);
    const skillFileRepo = ctx.getRepository(SkillFileEntity);
    const skillGroupRepo = ctx.getRepository(SkillGroupEntity);

    const name = await this.nameResolver.resolveUniqueName(skill.name, skillRepo);
    const groupId = await this.ensureGroupId(skill.groupName, skillGroupRepo);

    const saved = await skillRepo.save(
      skillRepo.create({
        name,
        description: skill.description,
        groupId,
      }),
    );

    for (const file of SkillFilePathPolicy.filterSkillFiles(skill.files)) {
      await skillFileRepo.save(
        skillFileRepo.create({
          path: file.path,
          content: file.content,
          // `{ id } as SkillEntity` is a TypeORM FK stub: references the
          // row without issuing a SELECT. Same pattern the old mapper used.
          skill: { id: saved.id } as SkillEntity,
        }),
      );
    }

    this.logger.info(`completed id=${saved.id}`);
    return { id: saved.id };
  }

  private async ensureGroupId(groupName: string | null, groupRepo: Repository<SkillGroupEntity>): Promise<string | null> {
    if (!groupName) return null;
    const existing = await groupRepo.findOne({ where: { name: groupName } });
    if (existing) return existing.id;
    const created = await groupRepo.save(groupRepo.create({ name: groupName }));
    return created.id;
  }
}
