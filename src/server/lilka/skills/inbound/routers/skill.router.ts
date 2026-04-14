import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateSkillFileInput,
  CreateSkillFileSchema,
  type CreateSkillInput,
  DeleteSkillFileByIdInput,
  DeleteSkillFileMutationInput,
  DeleteSkillFileMutationOutput,
  FindOnlineSkillsQueryInput,
  FindOnlineSkillsQueryOutput,
  InstallSkillMutationInput,
  InstallSkillMutationOutput,
  MutationCreateSkillInput,
  MutationCreateSkillOutput,
  MutationDeleteSkillInput,
  MutationDeleteSkillOutput,
  MutationUpdateSkillInput,
  MutationUpdateSkillOutput,
  QuerySkillByIdInput,
  QuerySkillByIdOutput,
  QuerySkillFilesInput,
  QuerySkillFilesOutput,
  QuerySkillsOutput,
  SkillFileSchema,
  type UpdateSkillFileInput,
  UpdateSkillFileSchema,
  type UpdateSkillInput,
} from '@/server/lilka/skills/domain/dtos/skill.dto';
import { SkillService } from '../../domain/services/skill.service';
import { SkillFormatter } from '../formatters/skill.formatter';

@Router({ alias: 'skillRouter' })
export class SkillRouter {
  constructor(
    @Inject(SkillService) private readonly skillService: SkillService,
    private readonly skillFormatter: SkillFormatter,
  ) {}

  @Query({
    output: QuerySkillsOutput,
  })
  async querySkills() {
    const skills = await this.skillService.findAll();
    return this.skillFormatter.toDtoList(skills);
  }

  @Query({
    input: QuerySkillByIdInput,
    output: QuerySkillByIdOutput,
  })
  async querySkillById(@Input() id: string) {
    const skill = await this.skillService.findById(id);
    return skill ? this.skillFormatter.toDto(skill) : null;
  }

  @Mutation({
    input: FindOnlineSkillsQueryInput,
    output: FindOnlineSkillsQueryOutput,
  })
  findOnlineSkills(@Input() input: { query: string }) {
    return this.skillService.findOnline(input.query);
  }

  @Mutation({
    input: MutationCreateSkillInput,
    output: MutationCreateSkillOutput,
  })
  async createSkill(@Input() data: CreateSkillInput) {
    const skill = await this.skillService.create(data);
    return skill ? this.skillFormatter.toDto(skill) : null;
  }

  @Mutation({
    input: MutationUpdateSkillInput,
    output: MutationUpdateSkillOutput,
  })
  async updateSkill(@Input() data: UpdateSkillInput) {
    const skill = await this.skillService.update(data);
    return skill ? this.skillFormatter.toDto(skill) : null;
  }

  @Mutation({
    input: MutationDeleteSkillInput,
    output: MutationDeleteSkillOutput,
  })
  async deleteSkill(@Input() id: string) {
    return this.skillService.delete(id);
  }

  @Mutation({
    input: InstallSkillMutationInput,
    output: InstallSkillMutationOutput,
  })
  async installSkill(@Input() input: { repo: string; skillName?: string }) {
    await this.skillService.install(input.repo, input.skillName);
    return { success: true };
  }

  @Mutation({
    input: DeleteSkillFileMutationInput,
    output: DeleteSkillFileMutationOutput,
  })
  async deleteSkillFile(@Input() input: { id: string }) {
    await this.skillService.deleteWithFile(input.id);
    return { success: true };
  }

  @Query({
    input: QuerySkillFilesInput,
    output: QuerySkillFilesOutput,
  })
  async querySkillFiles(@Input() skillId: string) {
    const files = await this.skillService.findFilesBySkillId(skillId);
    return this.skillFormatter.toFileDtoList(files);
  }

  @Mutation({
    input: CreateSkillFileSchema,
    output: SkillFileSchema,
  })
  async createSkillFile(@Input() data: CreateSkillFileInput) {
    const file = await this.skillService.createFile(data);
    return this.skillFormatter.toFileDto(file);
  }

  @Mutation({
    input: UpdateSkillFileSchema,
    output: SkillFileSchema,
  })
  async updateSkillFile(@Input() data: UpdateSkillFileInput) {
    const file = await this.skillService.updateFile(data);
    if (!file) throw new Error('File not found after update');
    return this.skillFormatter.toFileDto(file);
  }

  @Mutation({
    input: DeleteSkillFileByIdInput,
  })
  deleteSkillFileById(@Input() fileId: string) {
    return this.skillService.deleteFile(fileId);
  }
}
