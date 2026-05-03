import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';

import type { ProjectMemberEntity } from '../entities/project-member.entity';
import { ProjectMemberRepository } from '../repositories/project-member.repository';

@Injectable()
export class QueryProjectMembersUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly memberRepository: ProjectMemberRepository,
  ) {
    this.logger.setContext(QueryProjectMembersUseCase.name);
  }

  async execute(projectId: string): Promise<Result<ProjectMemberEntity[]>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ projectId })}`, async () => {
      return this.memberRepository.findByProject(projectId);
    });
  }
}
