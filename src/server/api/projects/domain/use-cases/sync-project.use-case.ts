import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PROJECT_SNAPSHOT_SCHEMA_VERSION } from '@/server/shared/schemas/project-snapshot.schema';
import type { SyncProjectCommand } from '../dtos/project.commands';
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

  async execute(userId: string, input: SyncProjectCommand, tenantId?: string): Promise<SyncResult> {
    this.logger.info(`Syncing project id=${input.id} clientVersion=${input.version}`);
    const snapshotVersion = (input.snapshot as Record<string, unknown>).schemaVersion;
    if (snapshotVersion !== PROJECT_SNAPSHOT_SCHEMA_VERSION) {
      throw new BadRequestException(`Unsupported project snapshot schemaVersion: ${String(snapshotVersion)}`);
    }

    const project = await this.repository.findById(input.id, tenantId);
    if (!project) throw new NotFoundException('Project not found');

    // Check membership
    const member = await this.repository.findMember(input.id, userId);
    if (!member) throw new NotFoundException('Not a member of this project');
    if (member.role === 'viewer') throw new ForbiddenException('Viewers cannot sync project snapshots');

    // Conflict: client version is behind server
    if (input.version < project.version) {
      this.logger.info(`Conflict detected: client=${input.version} server=${project.version}`);
      return { status: 'conflict', version: project.version, snapshot: project.snapshot };
    }

    const saved = await this.repository.updateSnapshotIfVersionMatches(project.id, input.version, input.snapshot);
    if (!saved) {
      const latest = await this.repository.findById(input.id);
      if (!latest) throw new NotFoundException('Project not found');
      this.logger.info(`Conflict detected during atomic update: client=${input.version} server=${latest.version}`);
      return { status: 'conflict', version: latest.version, snapshot: latest.snapshot };
    }

    this.logger.info(`Project synced id=${saved.id} newVersion=${saved.version}`);
    return { status: 'ok', version: saved.version, snapshot: saved.snapshot };
  }
}
