import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { hashProjectInviteToken } from './create-project-invite.use-case';

@Injectable()
export class JoinProjectByInviteUseCase {
  constructor(
    @InjectPinoLogger(JoinProjectByInviteUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: ProjectRepository,
  ) {}

  async execute(userId: string, token: string): Promise<ProjectEntity> {
    this.logger.info('Joining project by invite');
    const result = await this.repository.joinByActiveInvite(hashProjectInviteToken(token), userId, new Date());
    if (result.status === 'invalid') throw new NotFoundException('Invalid, expired, or revoked invite');
    if (result.status === 'already-member') throw new ConflictException('Already a member');
    this.logger.info(`User ${userId} joined project ${result.project.id}`);
    return result.project;
  }
}
