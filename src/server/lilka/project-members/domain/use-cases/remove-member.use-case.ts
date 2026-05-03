import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';

import { ProjectMemberDto, type RemoveMemberInput } from '../dtos/project-member.dto';
import { ProjectMemberRepository } from '../repositories/project-member.repository';

export type { RemoveMemberInput };

@Injectable()
export class RemoveMemberUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly memberRepository: ProjectMemberRepository,
  ) {
    this.logger.setContext(RemoveMemberUseCase.name);
  }

  async execute(data: RemoveMemberInput): Promise<Result<void>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(data)}`, async () => {
      const parseResult = ProjectMemberDto.RemoveMemberInput.safeParse(data);
      if (!parseResult.success) {
        throw new BadRequestException(parseResult.error.message);
      }

      const { projectId, userId } = parseResult.data;

      const member = await this.memberRepository.findByProjectAndUser(projectId, userId);
      if (!member) {
        throw new NotFoundException('Membro não encontrado');
      }

      if (member.role === 'owner') {
        throw new BadRequestException('Não é possível remover o owner do projeto');
      }

      await this.memberRepository.delete(member.id);
    });
  }
}
