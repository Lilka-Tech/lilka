import { join, resolve } from 'node:path';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { HARNESS_DIRECTORY_NAME } from '@/server/shared/schemas/harness-git.schema';
import type { ResolvedPortableRoot } from '../../portable/portable-root.types';
import { PortableRootResolver } from '../../portable/portable-root-resolver.service';

export type HarnessRepositoryMode = 'project' | 'dedicated';

export interface ResolvedHarnessLocation {
  /** Absolute filesystem root that holds manifest.yaml, resources/, events/. */
  harnessRoot: string;
  /**
   * `project`: harness lives at `<localFolderPath>/.agents`.
   * `dedicated`: harness lives at the configured external repository path,
   * which is itself the harness root.
   */
  mode: HarnessRepositoryMode;
}

/**
 * Single source of truth for locating a project's shared harness.
 *
 * Enforces the 1:1 model: a project points either at the embedded `.agents`
 * folder inside its workspace or at exactly one dedicated external repository.
 */
@Injectable()
export class HarnessLocationResolver {
  constructor(
    private readonly projects: ProjectRepository,
    // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
    private readonly portableRoots: PortableRootResolver = new PortableRootResolver(),
  ) {}

  /** Resolve the harness location for a project entity already loaded. */
  resolveForProject(project: Pick<ProjectEntity, 'localFolderPath' | 'harnessRepositoryPath'>): ResolvedHarnessLocation {
    const dedicated = project.harnessRepositoryPath?.trim();
    if (dedicated) {
      return { harnessRoot: resolve(dedicated), mode: 'dedicated' };
    }
    const localFolderPath = project.localFolderPath?.trim();
    if (!localFolderPath) {
      throw new ConflictException('The project has no configured local workspace');
    }
    return { harnessRoot: join(resolve(localFolderPath), HARNESS_DIRECTORY_NAME), mode: 'project' };
  }

  /** Resolve the harness location for a project by id. */
  async resolve(projectId: string): Promise<ResolvedHarnessLocation & { project: ProjectEntity }> {
    const project = await this.projects.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    return { ...this.resolveForProject(project), project };
  }

  /** Portable authority used by migration and new resource projections. */
  resolvePortableForProject(project: Pick<ProjectEntity, 'localFolderPath' | 'harnessRepositoryPath'>): Promise<ResolvedPortableRoot> {
    return this.portableRoots.resolveForProject(project);
  }

  async resolvePortable(projectId: string): Promise<ResolvedPortableRoot & { project: ProjectEntity }> {
    const project = await this.projects.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    return { ...(await this.resolvePortableForProject(project)), project };
  }
}
