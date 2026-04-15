import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  CreateSkillGroupSchema,
  MutationDeleteSkillGroupInput,
  UpdateSkillGroupSchema,
} from '@/server/lilka/skills/domain/dtos/skill-group.dto';
import { SkillGroupResponseDto } from '@/server/lilka/skills/inbound/response-dtos/skill-group.response-dto';
import { SkillGroupService } from '../../domain/services/skill-group.service';
import { SkillFormatter } from '../formatters/skill.formatter';

@Router({ alias: 'skillGroupRouter' })
export class SkillGroupRouter {
  constructor(
    @Inject(SkillGroupService) private readonly skillGroupService: SkillGroupService,
    private readonly skillFormatter: SkillFormatter,
  ) {}

  @Query({
    output: SkillGroupResponseDto.QuerySkillGroupsOutput,
  })
  async querySkillGroups() {
    const groups = await this.skillGroupService.findAll();
    return this.skillFormatter.toSkillGroupListResponse(groups);
  }

  @Mutation({
    input: CreateSkillGroupSchema,
    output: SkillGroupResponseDto.SkillGroupResponse,
  })
  async createSkillGroup(@Input() data: { name: string; description?: string; icon?: string }) {
    const group = await this.skillGroupService.create(data);
    return this.skillFormatter.toSkillGroupResponse(group);
  }

  @Mutation({
    input: UpdateSkillGroupSchema,
    output: SkillGroupResponseDto.SkillGroupResponse,
  })
  async updateSkillGroup(
    @Input() data: { id: string; name?: string; description?: string; icon?: string },
  ) {
    const group = await this.skillGroupService.update(data);
    if (!group) throw new Error('Skill group not found after update');
    return this.skillFormatter.toSkillGroupResponse(group);
  }

  @Mutation({
    input: MutationDeleteSkillGroupInput,
    output: SkillGroupResponseDto.MutationDeleteSkillGroupOutput,
  })
  async deleteSkillGroup(@Input() id: string) {
    const group = await this.skillGroupService.delete(id);
    return group ? this.skillFormatter.toSkillGroupResponse(group) : null;
  }
}
