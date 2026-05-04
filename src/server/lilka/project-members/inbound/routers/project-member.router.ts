import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { AddMemberInput, ChangeMemberRoleInput, RemoveMemberInput } from '@/server/lilka/project-members/domain/dtos/project-member.dto';
import { ProjectMemberDto } from '@/server/lilka/project-members/domain/dtos/project-member.dto';
import { ProjectMemberResponseDto } from '@/server/lilka/project-members/inbound/response-dtos/project-member.response-dto';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { AddMemberUseCase } from '../../domain/use-cases/add-member.use-case';
import { ChangeMemberRoleUseCase } from '../../domain/use-cases/change-member-role.use-case';
import { QueryProjectMembersUseCase } from '../../domain/use-cases/query-project-members.use-case';
import { RemoveMemberUseCase } from '../../domain/use-cases/remove-member.use-case';
import { ProjectMemberFormatter } from '../formatters/project-member.formatter';

@Router({ alias: 'projectMemberRouter' })
export class ProjectMemberRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryProjectMembersUseCase: QueryProjectMembersUseCase,
    private readonly addMemberUseCase: AddMemberUseCase,
    private readonly removeMemberUseCase: RemoveMemberUseCase,
    private readonly changeMemberRoleUseCase: ChangeMemberRoleUseCase,
    private readonly projectMemberFormatter: ProjectMemberFormatter,
    private readonly domainErrorMapper: DomainErrorMapper,
  ) {
    this.logger.setContext(ProjectMemberRouter.name);
  }

  @Query({
    input: ProjectMemberDto.QueryProjectMembersInput,
    output: ProjectMemberResponseDto.QueryProjectMembersOutput,
  })
  async queryProjectMembers(@Input() data: { projectId: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const [members, err] = await this.queryProjectMembersUseCase.execute(data.projectId);
      if (err) throw err;
      const result = this.projectMemberFormatter.toListResponse(members ?? []);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: ProjectMemberDto.AddMemberInput,
    output: ProjectMemberResponseDto.MutationAddMemberOutput,
  })
  async addMember(@Input() data: AddMemberInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const [member, err] = await this.domainErrorMapper.runMapped(() => this.addMemberUseCase.execute(data));
      if (err || !member) throw err || new Error('Failed to add member');
      const result = this.projectMemberFormatter.toItemResponse(member);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: ProjectMemberDto.RemoveMemberInput,
    output: ProjectMemberResponseDto.MutationRemoveMemberOutput,
  })
  async removeMember(@Input() data: RemoveMemberInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const [, err] = await this.domainErrorMapper.runMapped(() => this.removeMemberUseCase.execute(data));
      if (err) throw err;
      this.logger.info(`completed`);
      return { success: true };
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: ProjectMemberDto.ChangeMemberRoleInput,
    output: ProjectMemberResponseDto.MutationChangeMemberRoleOutput,
  })
  async changeMemberRole(@Input() data: ChangeMemberRoleInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const [member, err] = await this.domainErrorMapper.runMapped(() => this.changeMemberRoleUseCase.execute(data));
      if (err || !member) throw err || new Error('Failed to change member role');
      const result = this.projectMemberFormatter.toItemResponse(member);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
