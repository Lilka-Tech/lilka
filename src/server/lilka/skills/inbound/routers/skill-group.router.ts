import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  CreateSkillGroupSchema,
  MutationDeleteSkillGroupInput,
  MutationDeleteSkillGroupOutput,
  QuerySkillGroupsOutput,
  SkillGroupSchema,
  UpdateSkillGroupSchema,
} from '@/server/lilka/skills/domain/dtos/skill-group.dto';
import { SkillGroupService } from '../../domain/services/skill-group.service';
import { SkillFormatter } from '../formatters/skill.formatter';

@Router({ alias: 'skillGroupRouter' })
export class SkillGroupRouter {
  constructor(
    @Inject(SkillGroupService) private readonly skillGroupService: SkillGroupService,
    private readonly skillFormatter: SkillFormatter,
  ) {}

  @Query({
    output: QuerySkillGroupsOutput,
  })
  async querySkillGroups() {
    const groups = await this.skillGroupService.findAll();
    return this.skillFormatter.toGroupDtoList(groups);
  }

  @Mutation({
    input: CreateSkillGroupSchema,
    output: SkillGroupSchema,
  })
  async createSkillGroup(@Input() data: { name: string; description?: string; icon?: string }) {
    const group = await this.skillGroupService.create(data);
    return this.skillFormatter.toGroupDto(group);
  }

  @Mutation({
    input: UpdateSkillGroupSchema,
    output: SkillGroupSchema,
  })
  async updateSkillGroup(
    @Input() data: { id: string; name?: string; description?: string; icon?: string },
  ) {
    const group = await this.skillGroupService.update(data);
    if (!group) throw new Error('Skill group not found after update');
    return this.skillFormatter.toGroupDto(group);
  }

  @Mutation({
    input: MutationDeleteSkillGroupInput,
    output: MutationDeleteSkillGroupOutput,
  })
  async deleteSkillGroup(@Input() id: string) {
    const group = await this.skillGroupService.delete(id);
    return group ? this.skillFormatter.toGroupDto(group) : null;
  }
}
