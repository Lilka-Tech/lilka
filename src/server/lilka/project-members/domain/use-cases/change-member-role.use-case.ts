import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';

import { type ChangeMemberRoleInput, ProjectMemberDto } from '../dtos/project-member.dto';
import type { ProjectMemberEntity } from '../entities/project-member.entity';
import { ProjectMemberRepository } from '../repositories/project-member.repository';

export type { ChangeMemberRoleInput };

@Injectable()
export class ChangeMemberRoleUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly memberRepository: ProjectMemberRepository,
  ) {
    this.logger.setContext(ChangeMemberRoleUseCase.name);
  }

  async execute(data: ChangeMemberRoleInput): Promise<Result<ProjectMemberEntity>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(data)}`, async () => {
      const parseResult = ProjectMemberDto.ChangeMemberRoleInput.safeParse(data);
      if (!parseResult.success) {
        throw new BadRequestException(parseResult.error.message);
      }

      const { projectId, userId, role } = parseResult.data;

      const member = await this.memberRepository.findByProjectAndUser(projectId, userId);
      if (!member) {
        throw new NotFoundException('Membro não encontrado');
      }

      if (member.role === 'owner') {
        throw new BadRequestException('Não é possível alterar o role do owner');
      }

      await this.memberRepository.update(member.id, { role });

      return { ...member, role };
    });
  }
}
