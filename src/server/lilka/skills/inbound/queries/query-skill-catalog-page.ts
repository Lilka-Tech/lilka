import type { DataSource } from 'typeorm';
import { SkillEntity } from '../../domain/entities/skill.entity';
import { SkillValidatorService } from '../../domain/services/skill-validator.service';
import { toSkillResponse } from '../dtos/skill.dto';
export type SkillCatalogInput = {
  cursor?: string | null;
  limit?: number;
  search?: string;
  projectId?: string;
  includeGlobal?: boolean;
  includeReadOnly?: boolean;
  includeInvalid?: boolean;
};
/** Scope and page before materialization; file contents are available only through detail. */
export async function querySkillCatalogPage(dataSource: DataSource, input: SkillCatalogInput) {
  const limit = input.limit ?? 100;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error('SKILL_CATALOG_PAGE_LIMIT');
  const query = dataSource
    .getRepository(SkillEntity)
    .createQueryBuilder('skill')
    .select('skill.id', 'id')
    .addSelect('substr(skill.name,1,512)', 'name')
    .addSelect('substr(skill.description,1,4096)', 'description')
    .addSelect('length(skill.name)>512 OR length(skill.description)>4096', 'metadataProjected')
    .addSelect('skill.installationOrigin', 'installationOrigin')
    .addSelect('skill.originProjectId', 'originProjectId')
    .addSelect('skill.originCapabilityId', 'originCapabilityId')
    .addSelect('skill.groupId', 'groupId')
    .addSelect('skill.clonedFromSkillId', 'clonedFromSkillId')
    .addSelect('skill.clonedFromVersion', 'clonedFromVersion')
    .addSelect('skill.clonedAt', 'clonedAt')
    .leftJoin('skill.group', 'group')
    .addSelect('substr("group".name,1,512)', 'groupName')
    .addSelect('(SELECT COUNT(*) FROM skill_file_entity f WHERE f.skillId=skill.id)', 'fileCount')
    .orderBy('skill.id', 'ASC')
    .limit(limit + 1);
  if (input.cursor) query.andWhere('skill.id > :cursor', { cursor: input.cursor });
  if (input.projectId)
    query.andWhere(
      input.includeGlobal !== false && input.includeReadOnly !== false
        ? "(skill.originProjectId=:projectId OR skill.originProjectId IS NULL OR skill.originProjectId='')"
        : 'skill.originProjectId=:projectId',
      { projectId: input.projectId },
    );
  else if (input.includeGlobal === false || input.includeReadOnly === false)
    query.andWhere("skill.originProjectId IS NOT NULL AND skill.originProjectId!=''");
  if (input.includeReadOnly === false) query.andWhere("(skill.originCapabilityId IS NULL OR skill.originCapabilityId='')");
  if (input.search) {
    if (input.search.length > 200) throw new Error('SKILL_CATALOG_SEARCH_LIMIT');
    const search = '%' + input.search.replace(/[\\%_]/g, (value) => '\\' + value) + '%';
    query.andWhere("(skill.name LIKE :search ESCAPE '\\' OR skill.description LIKE :search ESCAPE '\\' OR \"group\".name LIKE :search ESCAPE '\\')", {
      search,
    });
  }
  const rows = await query.getRawMany();
  const page = rows.slice(0, limit);
  const validator = new SkillValidatorService();
  return {
    items: page
      .filter((skill) => input.includeInvalid || !validator.isInvalid(skill))
      .map((skill) => {
        const { files: _files, ...summary } = toSkillResponse({
          ...skill,
          clonedAt: skill.clonedAt
            ? dataSource.driver.prepareHydratedValue(
                skill.clonedAt,
                dataSource.getRepository(SkillEntity).metadata.findColumnWithPropertyName('clonedAt')!,
              )
            : null,
          group: skill.groupId ? { id: skill.groupId, name: skill.groupName } : null,
        } as SkillEntity);
        return {
          ...summary,
          fileCount: Number(skill.fileCount),
          metadataProjected: Boolean(skill.metadataProjected),
        };
      }),
    nextCursor: rows.length > limit ? page.at(-1)!.id : null,
  };
}
