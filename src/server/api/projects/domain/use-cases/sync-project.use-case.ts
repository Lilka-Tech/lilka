import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SyncProjectInput } from '../../inbound/dtos/project.dto';
import { ProjectRepository } from '../repositories/project.repository';

export type SyncResult = {
  status: 'ok' | 'conflict';
  version: number;
  snapshot: Record<string, unknown>;
};

@Injectable()
export class SyncProjectUseCase {
  constructor(
    @InjectPinoLogger(SyncProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: ProjectRepository,
  ) {}

  async execute(userId: string, input: SyncProjectInput): Promise<SyncResult> {
    this.logger.info(`Syncing project id=${input.id} clientVersion=${input.version}`);
    const project = await this.repository.findById(input.id);
    if (!project) throw new NotFoundException('Project not found');

    // Check membership
    const member = await this.repository.findMember(input.id, userId);
    if (!member) throw new NotFoundException('Not a member of this project');

    // Conflict: client version is behind server
    if (input.version < project.version) {
      this.logger.info(`Conflict detected: client=${input.version} server=${project.version}`);
      return { status: 'conflict', version: project.version, snapshot: project.snapshot };
    }

    // Accept update
    project.snapshot = input.snapshot;
    project.version = project.version + 1;
    const saved = await this.repository.save(project);
    this.logger.info(`Project synced id=${saved.id} newVersion=${saved.version}`);
    return { status: 'ok', version: saved.version, snapshot: saved.snapshot };
  }
}
