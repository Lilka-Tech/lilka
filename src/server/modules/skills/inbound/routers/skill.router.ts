import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateSkillInput,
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
  QuerySkillsOutput,
  type UpdateSkillInput,
} from '@/server/modules/skills/inbound/dtos/skill.dtos';
import { SkillService } from '../../domain/services/skill.service';

@Router()
export class SkillRouter {
  constructor(private readonly skillService: SkillService) {}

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
}
