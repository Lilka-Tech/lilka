import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeleteResult, Equal, In, IsNull, Not, Or, Repository } from 'typeorm';
import z from 'zod';
import { SkillEntity } from '../../domain/entities/skill.entity';
import { SkillFileEntity } from '../../domain/entities/skill-file.entity';
import { type SkillQueryScope, SkillRepository, SkillWithFiles } from '../../domain/repositories/skill.repository';
import { SkillFilePathPolicy } from '../../domain/services/skill-file-path.policy';
import { SkillDto, type SkillUpdateData } from '../../domain/types/skill.types';

@Injectable()
export class SkillRepositoryAdapter implements SkillRepository {
  constructor(
    @InjectPinoLogger(SkillRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(SkillEntity)
    private readonly repo: Repository<SkillEntity>,
    @InjectRepository(SkillFileEntity)
    private readonly fileRepo: Repository<SkillFileEntity>,
  ) {}

  private async hydrateFiles(skill: SkillEntity): Promise<SkillWithFiles> {
    const files = await this.fileRepo.find({ where: { skill: { id: skill.id } } });
    return Object.assign(skill, { files: SkillFilePathPolicy.filterSkillFiles(files) });
  }

  private async hydrateFilesForMany(skills: SkillEntity[]): Promise<SkillWithFiles[]> {
    const filesBySkill = new Map<string, SkillFileEntity[]>();
    // Stay below conservative SQLite parameter limits, independent of package count.
    const batchSize = 500;
    for (let offset = 0; offset < skills.length; offset += batchSize) {
      const ids = skills.slice(offset, offset + batchSize).map((skill) => skill.id);
      const files = await this.fileRepo.find({ where: { skill: { id: In(ids) } } });
      for (const file of files) {
        const entries = filesBySkill.get(file.skillId) ?? [];
        entries.push(file);
        filesBySkill.set(file.skillId, entries);
      }
    }
    return skills.map((skill) => Object.assign(skill, { files: SkillFilePathPolicy.filterSkillFiles(filesBySkill.get(skill.id) ?? []) }));
  }

  async findAll(options: SkillQueryScope = {}): Promise<SkillWithFiles[]> {
    this.logger.info('input={}');
    const scope = options.projectId
      ? [
          { originProjectId: options.projectId },
          ...((options.includeGlobal ?? true) && options.includeReadOnly !== false ? [{ originProjectId: Or(IsNull(), Equal('')) }] : []),
        ]
      : [{ ...(options.includeGlobal === false || options.includeReadOnly === false ? { originProjectId: Not(Or(IsNull(), Equal(''))) } : {}) }];
    const where = scope.map((entry) => ({ ...entry, ...(options.includeReadOnly === false ? { originCapabilityId: Or(IsNull(), Equal('')) } : {}) }));
    const skills = await this.repo.find({ where, relations: ['group'] });
    const result = await this.hydrateFilesForMany(skills);
    this.logger.debug('completed');
    return result;
  }

  async findById(id: string): Promise<SkillWithFiles | null> {
    this.logger.debug(`input=${id}`);
    const skill = await this.repo.findOne({ where: { id }, relations: ['group'] });
    const result = skill ? await this.hydrateFiles(skill) : null;
    this.logger.debug('completed');
    return result;
  }

  async findByIds(ids: string[]): Promise<SkillWithFiles[]> {
    this.logger.debug(`input=${JSON.stringify(ids)}`);
    if (ids.length === 0) return [];
    const skills = await this.repo.find({ where: { id: In(ids) }, relations: ['group'] });
    const result = await this.hydrateFilesForMany(skills);
    this.logger.debug('completed');
    return result;
  }

  async findByOriginProjectId(projectId: string): Promise<SkillWithFiles[]> {
    const skills = await this.repo.find({ where: { originProjectId: projectId }, relations: ['group'] });
    return this.hydrateFilesForMany(skills);
  }

  async findByScope(projectId: string | null): Promise<SkillWithFiles[]> {
    const skills = await this.repo.find({ where: { originProjectId: projectId ?? IsNull() }, relations: ['group'] });
    return this.hydrateFilesForMany(skills);
  }

  async findByName(name: string, projectId?: string | null, systemTemplate = false): Promise<SkillWithFiles | null> {
    this.logger.debug(`input=${name}`);
    const skill = await this.repo.findOne({
      where: {
        name,
        ...(projectId !== undefined ? { originProjectId: projectId ?? IsNull() } : {}),
        ...(systemTemplate ? { installationOrigin: 'system' as const, clonedFromSkillId: IsNull(), originCapabilityId: IsNull() } : {}),
      },
      relations: ['group'],
    });
    const result = skill ? await this.hydrateFiles(skill) : null;
    this.logger.debug('completed');
    return result;
  }

  async create(data: z.infer<typeof SkillDto.CreateInput> & { originProjectId?: string | null }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const skill = this.repo.create(data);
    const result = this.repo.save(skill);
    this.logger.debug('completed');
    return result;
  }

  async update(data: SkillUpdateData) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const { id, name, description, groupId, promptTemplate } = data;
    const fields: Record<string, unknown> = {};
    if (name !== undefined) fields.name = name;
    if (description !== undefined) fields.description = description;
    if (groupId !== undefined) fields.groupId = groupId;
    if (promptTemplate !== undefined) fields.promptTemplate = promptTemplate;
    await this.repo.update(id, fields);
    const result = await this.findById(id);
    this.logger.debug('completed');
    return result;
  }

  delete(id: string): Promise<DeleteResult> {
    this.logger.debug(`input=${id}`);
    const result = this.repo.delete(id as string);
    this.logger.debug('completed');
    return result;
  }

  async findByIdWithGroup(id: string): Promise<SkillEntity | null> {
    this.logger.debug(`input=${id}`);
    const result = await this.repo.findOne({ where: { id }, relations: ['group'] });
    this.logger.debug(`completed`);
    return result;
  }

  async findFilesBySkillId(skillId: string): Promise<SkillFileEntity[]> {
    this.logger.debug(`input=${skillId}`);
    const result = SkillFilePathPolicy.filterSkillFiles(await this.fileRepo.find({ where: { skill: { id: skillId } } }));
    this.logger.debug(`completed`);
    return result;
  }
}
