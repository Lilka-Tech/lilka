import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ProjectWorkspacePolicyService } from '@/server/lilka/projects/domain/services/project-workspace-policy.service';
import { GitWorkspaceKind, isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';

export interface ResolvedProjectGitRepository {
  projectRoot: string;
  repositoryPath: string;
  repositories: string[];
}

@Injectable()
export class ProjectGitBoundaryService {
  constructor(
    private readonly projectRepository: ProjectRepository,
    private readonly workspacePolicy: ProjectWorkspacePolicyService,
  ) {}

  async resolveRepository(projectId: string, repositoryPath?: string | null): Promise<ResolvedProjectGitRepository> {
    const project = await this.projectRepository.findById(projectId);
    if (!project?.localFolderPath?.trim()) {
      throw new NotFoundException('Projeto não encontrado ou sem pasta de workspace.');
    }

    const inspection = await this.workspacePolicy.validate(project.localFolderPath, { allowHome: isHomeProjectPath(project.localFolderPath) });
    if (inspection.kind === GitWorkspaceKind.Home) {
      throw new BadRequestException('O projeto Home não suporta operações Git.');
    }
    if (inspection.repositories.length === 0) {
      throw new BadRequestException('Nenhum repositório Git encontrado neste projeto.');
    }

    const repositories = await Promise.all(inspection.repositories.map((repo) => realpath(repo)));
    const target = repositoryPath?.trim() ? await this.matchRepository(repositories, repositoryPath.trim()) : repositories[0];

    return { projectRoot: inspection.root, repositoryPath: target, repositories };
  }

  private async matchRepository(repositories: string[], repositoryPath: string): Promise<string> {
    let candidate: string;
    try {
      candidate = await realpath(repositoryPath);
    } catch {
      throw new BadRequestException('Repositório inválido ou inacessível.');
    }

    for (const repo of repositories) {
      if (repo === candidate || candidate.startsWith(`${repo}${path.sep}`)) {
        return repo;
      }
    }

    throw new BadRequestException('Repositório fora do boundary do projeto.');
  }
}
