import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CreateSkillGroupSchema, MutationDeleteSkillGroupInput, UpdateSkillGroupSchema } from '@/server/lilka/skills/domain/types/skill-group.types';
import { SkillGroupService } from '../../domain/services/skill-group.service';
import { SkillGroupListResponseSchema, SkillGroupResponseSchema, toSkillGroupListResponse, toSkillGroupResponse } from '../dtos/skill.dto';

@Router()
export class SkillGroupRouter {
  constructor(
    @InjectPinoLogger(SkillGroupRouter.name)
    private readonly logger: PinoLogger,
    private readonly skillGroupService: SkillGroupService,
  ) {}

  @Query({
    output: SkillGroupListResponseSchema,
  })
  async querySkillGroups() {
    this.logger.debug(`input={}`);
    try {
      const groups = await this.skillGroupService.findAll();
      const result = toSkillGroupListResponse(groups);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: CreateSkillGroupSchema,
    output: SkillGroupResponseSchema,
  })
  async createSkillGroup(@Input() data: { name: string; description?: string; icon?: string }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      const group = await this.skillGroupService.create(data);
      const result = toSkillGroupResponse(group);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: UpdateSkillGroupSchema,
    output: SkillGroupResponseSchema,
  })
  async updateSkillGroup(@Input() data: { id: string; name?: string; description?: string; icon?: string }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      const group = await this.skillGroupService.update(data);
      if (!group) throw new Error('Skill group not found after update');
      const result = toSkillGroupResponse(group);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationDeleteSkillGroupInput,
    output: SkillGroupResponseSchema.nullable(),
  })
  async deleteSkillGroup(@Input() id: string) {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const group = await this.skillGroupService.delete(id);
      const result = group ? toSkillGroupResponse(group) : null;
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
