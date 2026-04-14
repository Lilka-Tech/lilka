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

@Router({ alias: 'skillRouter' })
export class SkillRouter {
  constructor(@Inject(SkillService) private readonly skillService: SkillService) {}

  @Query({
    output: QuerySkillsOutput,
  })
  querySkills() {
    return this.skillService.findAll();
  }

  @Query({
    input: QuerySkillByIdInput,
    output: QuerySkillByIdOutput,
  })
  querySkillById(@Input() id: string) {
    return this.skillService.findById(id);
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
  createSkill(@Input() data: CreateSkillInput) {
    return this.skillService.create(data);
  }

  @Mutation({
    input: MutationUpdateSkillInput,
    output: MutationUpdateSkillOutput,
  })
  updateSkill(@Input() data: UpdateSkillInput) {
    return this.skillService.update(data);
  }

  @Mutation({
    input: MutationDeleteSkillInput,
    output: MutationDeleteSkillOutput,
  })
  deleteSkill(@Input() id: string) {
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
  querySkillFiles(@Input() skillId: string) {
    return this.skillService.findFilesBySkillId(skillId);
  }

  @Mutation({
    input: CreateSkillFileSchema,
    output: SkillFileSchema,
  })
  createSkillFile(@Input() data: CreateSkillFileInput) {
    return this.skillService.createFile(data);
  }

  @Mutation({
    input: UpdateSkillFileSchema,
    output: SkillFileSchema,
  })
  updateSkillFile(@Input() data: UpdateSkillFileInput) {
    return this.skillService.updateFile(data);
  }

  @Mutation({
    input: DeleteSkillFileByIdInput,
  })
  deleteSkillFileById(@Input() fileId: string) {
    return this.skillService.deleteFile(fileId);
  }
}
