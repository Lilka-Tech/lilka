import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class JoinProjectByInviteUseCase {
  constructor(
    @InjectPinoLogger(JoinProjectByInviteUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: ProjectRepository,
  ) {}

  async execute(userId: string, inviteCode: string): Promise<ProjectEntity> {
    this.logger.info(`Joining project by invite code`);
    const project = await this.repository.findByInviteCode(inviteCode);
    if (!project) throw new NotFoundException('Invalid invite code');

    const existing = await this.repository.findMember(project.id, userId);
    if (existing) throw new ConflictException('Already a member');

    await this.repository.addMember({ projectId: project.id, userId, role: 'editor' });
    this.logger.info(`User ${userId} joined project ${project.id}`);
    return project;
  }
}
