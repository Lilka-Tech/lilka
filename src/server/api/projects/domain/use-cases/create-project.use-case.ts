import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { CreateProjectInput } from '../../inbound/dtos/project.dto';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class CreateProjectUseCase {
  constructor(
    @InjectPinoLogger(CreateProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: ProjectRepository,
  ) {}

  async execute(ownerId: string, input: CreateProjectInput): Promise<ProjectEntity> {
    this.logger.info(`Creating project name="${input.name}" owner=${ownerId}`);
    const inviteCode = input.visibility === 'shared' ? randomBytes(8).toString('hex') : null;
    const project = await this.repository.save({
      name: input.name,
      emoji: input.emoji ?? null,
      description: input.description ?? null,
      visibility: input.visibility,
      ownerId,
      inviteCode,
      snapshot: input.snapshot,
      version: 1,
    });
    await this.repository.addMember({ projectId: project.id, userId: ownerId, role: 'owner' });
    this.logger.info(`Project created id=${project.id}`);
    return project;
  }
}
