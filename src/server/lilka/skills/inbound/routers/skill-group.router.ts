import { Inject } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CreateSkillGroupSchema, MutationDeleteSkillGroupInput, UpdateSkillGroupSchema } from '@/server/lilka/skills/domain/dtos/skill-group.dto';
import { SkillGroupResponseDto } from '@/server/lilka/skills/inbound/response-dtos/skill-group.response-dto';
import { SkillGroupService } from '../../domain/services/skill-group.service';
import { SkillFormatter } from '../formatters/skill.formatter';

@Router({ alias: 'skillGroupRouter' })
export class SkillGroupRouter {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(SkillGroupService) private readonly skillGroupService: SkillGroupService,
    private readonly skillFormatter: SkillFormatter,
  ) {}

  @Query({
    output: SkillGroupResponseDto.QuerySkillGroupsOutput,
  })
  async querySkillGroups() {
    this.logger.info(`input={}`);
    try {
      const groups = await this.skillGroupService.findAll();
      const result = this.skillFormatter.toSkillGroupListResponse(groups);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: CreateSkillGroupSchema,
    output: SkillGroupResponseDto.SkillGroupResponse,
  })
  async createSkillGroup(@Input() data: { name: string; description?: string; icon?: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const group = await this.skillGroupService.create(data);
      const result = this.skillFormatter.toSkillGroupResponse(group);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: UpdateSkillGroupSchema,
    output: SkillGroupResponseDto.SkillGroupResponse,
  })
  async updateSkillGroup(@Input() data: { id: string; name?: string; description?: string; icon?: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const group = await this.skillGroupService.update(data);
      if (!group) throw new Error('Skill group not found after update');
      const result = this.skillFormatter.toSkillGroupResponse(group);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationDeleteSkillGroupInput,
    output: SkillGroupResponseDto.MutationDeleteSkillGroupOutput,
  })
  async deleteSkillGroup(@Input() id: string) {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const group = await this.skillGroupService.delete(id);
      const result = group ? this.skillFormatter.toSkillGroupResponse(group) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
