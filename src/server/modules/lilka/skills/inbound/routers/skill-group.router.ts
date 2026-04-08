import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  CreateSkillGroupSchema,
  MutationDeleteSkillGroupInput,
  MutationDeleteSkillGroupOutput,
  QuerySkillGroupsOutput,
  SkillGroupSchema,
  UpdateSkillGroupSchema,
} from '@/server/modules/lilka/skills/inbound/dtos/skill-group.dtos';
import { SkillGroupService } from '../../domain/services/skill-group.service';

@Router()
export class SkillGroupRouter {
  constructor(private readonly skillGroupService: SkillGroupService) {}

  @Query({
    output: QuerySkillGroupsOutput,
  })
  querySkillGroups() {
    return this.skillGroupService.findAll();
  }

  @Mutation({
    input: CreateSkillGroupSchema,
    output: SkillGroupSchema,
  })
  createSkillGroup(@Input() data: { name: string; description?: string; icon?: string }) {
    return this.skillGroupService.create(data);
  }

  @Mutation({
    input: UpdateSkillGroupSchema,
    output: SkillGroupSchema,
  })
  updateSkillGroup(@Input() data: { id: string; name?: string; description?: string; icon?: string }) {
    return this.skillGroupService.update(data);
  }

  @Mutation({
    input: MutationDeleteSkillGroupInput,
    output: MutationDeleteSkillGroupOutput,
  })
  deleteSkillGroup(@Input() id: string) {
    return this.skillGroupService.delete(id);
  }
}
