import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class ListMyProjectsUseCase {
  constructor(
    @InjectPinoLogger(ListMyProjectsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: ProjectRepository,
  ) {}

  async execute(userId: string, tenantId?: string): Promise<ProjectEntity[]> {
    this.logger.info(`Listing projects for user=${userId}`);
    return this.repository.findByMemberId(userId, tenantId);
  }
}
