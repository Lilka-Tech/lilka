import { ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { ProjectSnapshotUnitOfWorkContract } from '../contracts/project-snapshot-unit-of-work.contract';
import { ProjectRepository } from '../repositories/project.repository';
import { BuildProjectSnapshotUseCase } from './build-project-snapshot.use-case';
import { ApplyProjectSnapshotUseCase } from './apply-project-snapshot.use-case';

/** Copies the portable contract, never local authority, credentials or workspace access. */
@Injectable()
export class CloneLocalProjectUseCase {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly build: BuildProjectSnapshotUseCase,
    private readonly apply: ApplyProjectSnapshotUseCase,
    private readonly unitOfWork: ProjectSnapshotUnitOfWorkContract,
  ) {}

  async execute(projectId: string, actorId: string | null | undefined) {
    if (!actorId) throw new UnauthorizedException('AUTHENTICATION_REQUIRED');
    const source = await this.projects.findById(projectId);
    if (!source) throw new NotFoundException('Project not found');
    if ((source.ownerId && source.ownerId !== actorId) || (!source.ownerId && source.remoteId)) {
      throw new ForbiddenException('PROJECT_CLONE_NOT_AUTHORIZED');
    }
    const snapshot = await this.build.execute(projectId);
    snapshot.meta.name = `${source.name.slice(0, 85)} (copy)`;
    snapshot.meta.visibility = ProjectVisibility.PRIVATE;
    snapshot.meta.remoteVersion = 0;
    snapshot.meta.gitOrigins = [];
    // A clone grants no filesystem watch or workspace-file access. Content is portable.
    for (const trigger of snapshot.triggers) { trigger.isActive = false; trigger.folderPath = null; }
    // Missing workspace guide placeholders contain no portable content to copy.
    snapshot.harness.guides = snapshot.harness.guides.filter((guide) => guide.content.trim().length > 0);
    for (const guide of snapshot.harness.guides) { guide.sourceType = 'managed'; guide.sourcePath = null; }
    return this.unitOfWork.run(this, async (tx) => {
      const current = await tx.projects.findById(projectId);
      if (!current || current.ownerId !== source.ownerId || current.remoteId !== source.remoteId) throw new ForbiddenException('PROJECT_CLONE_AUTHORITY_CHANGED');
      const fresh = await tx.projects.create({ name: snapshot.meta.name, ownerId: actorId, localFolderPath: null, visibility: ProjectVisibility.PRIVATE });
      return tx.apply.execute(fresh.id, snapshot);
    });
  }
}
