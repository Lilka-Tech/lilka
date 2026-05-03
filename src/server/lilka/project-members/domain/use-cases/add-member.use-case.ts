import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';

import { type AddMemberInput, ProjectMemberDto } from '../dtos/project-member.dto';
import type { ProjectMemberEntity } from '../entities/project-member.entity';
import { ProjectMemberRepository } from '../repositories/project-member.repository';

export type { AddMemberInput };

@Injectable()
export class AddMemberUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly memberRepository: ProjectMemberRepository,
  ) {
    this.logger.setContext(AddMemberUseCase.name);
  }

  async execute(data: AddMemberInput): Promise<Result<ProjectMemberEntity>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(data)}`, async () => {
      const parseResult = ProjectMemberDto.AddMemberInput.safeParse(data);
      if (!parseResult.success) {
        throw new BadRequestException(parseResult.error.message);
      }

      const { projectId, userId, role } = parseResult.data;

      const existing = await this.memberRepository.findByProjectAndUser(projectId, userId);
      if (existing) {
        throw new ConflictException('Usuário já é membro deste projeto');
      }

      return this.memberRepository.create({ projectId, userId, role });
    });
  }
}
