import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateSkillInput,
  DeleteSkillFileMutation,
  FindOnlineSkillsQuery,
  InstallSkillMutation,
  MutationCreateSkill,
  MutationDeleteSkill,
  MutationUpdateSkill,
  QuerySkillById,
  QuerySkills,
  type UpdateSkillInput,
} from '@/server/modules/skills/inbound/dtos/skill.dtos';
import { SkillService } from '../../domain/services/skill.service';

@Router()
export class SkillRouter {
  constructor(private readonly skillService: SkillService) {}

  @Query({
    output: QuerySkills.output,
  })
  querySkills() {
    return this.skillService.findAll();
  }

  @Query({
    input: QuerySkillById.input,
    output: QuerySkillById.output,
  })
  querySkillById(@Input() id: string) {
    return this.skillService.findById(id);
  }

  @Query({
    input: FindOnlineSkillsQuery.input,
    output: FindOnlineSkillsQuery.output,
  })
  findOnlineSkills(@Input() input: { query: string }) {
    return this.skillService.findOnline(input.query);
  }

  @Mutation({
    input: MutationCreateSkill.input,
    output: MutationCreateSkill.output,
  })
  createSkill(@Input() data: CreateSkillInput) {
    return this.skillService.create(data);
  }

  @Mutation({
    input: MutationUpdateSkill.input,
    output: MutationUpdateSkill.output,
  })
  updateSkill(@Input() data: UpdateSkillInput) {
    return this.skillService.update(data);
  }

  @Mutation({
    input: MutationDeleteSkill.input,
    output: MutationDeleteSkill.output,
  })
  deleteSkill(@Input() id: string) {
    return this.skillService.delete(id);
  }

  @Mutation({
    input: InstallSkillMutation.input,
    output: InstallSkillMutation.output,
  })
  async installSkill(@Input() input: { repo: string; skillName?: string }) {
    await this.skillService.install(input.repo, input.skillName);
    return { success: true };
  }

  @Mutation({
    input: DeleteSkillFileMutation.input,
    output: DeleteSkillFileMutation.output,
  })
  async deleteSkillFile(@Input() input: { id: string }) {
    await this.skillService.deleteWithFile(input.id);
    return { success: true };
  }
}
