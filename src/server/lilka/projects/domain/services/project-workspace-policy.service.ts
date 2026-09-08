import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { BadRequestException, Injectable } from '@nestjs/common';
import { type GitWorkspaceInspection, GitWorkspaceKind, inspectGitWorkspace } from '@/server/shared/helpers/git-workspace.helper';

/**
 * Defines the repository boundary accepted by project-scoped workspaces.
 * The home project is the sole non-Git exception; every other project must
 * point at either a canonical Git root or a container with descendant Git roots.
 */
@Injectable()
export class ProjectWorkspacePolicyService {
  async validateAndNormalize(localFolderPath: string | null | undefined, options?: { allowHome?: boolean; fresh?: boolean }): Promise<string | null> {
    return (await this.validate(localFolderPath, options)).root;
  }

  async validate(localFolderPath: string | null | undefined, options?: { allowHome?: boolean; fresh?: boolean }): Promise<GitWorkspaceInspection> {
    if (!localFolderPath?.trim()) {
      throw new BadRequestException('Selecione a pasta raiz de um repositório Git.');
    }

    let canonicalPath: string;
    try {
      canonicalPath = await realpath(localFolderPath.trim());
    } catch {
      throw new BadRequestException('A pasta selecionada não existe ou não pode ser acessada.');
    }

    const canonicalHome = await realpath(homedir());
    if (canonicalPath === canonicalHome) {
      if (options?.allowHome) return { root: canonicalPath, kind: GitWorkspaceKind.Home, repositories: [] };
      throw new BadRequestException(
        'A pasta pessoal é reservada ao projeto Default. Selecione a raiz de um repositório Git ou uma pasta com repositórios em filhos diretos.',
      );
    }

    let inspection: GitWorkspaceInspection;
    try {
      inspection = await inspectGitWorkspace(canonicalPath, { fresh: options?.fresh });
    } catch {
      throw new BadRequestException('Não foi possível inspecionar os repositórios Git da pasta selecionada.');
    }

    if (inspection.kind === GitWorkspaceKind.SingleRepository && inspection.repositories[0] !== canonicalPath) {
      throw new BadRequestException(`Selecione a raiz do repositório Git: ${inspection.repositories[0]}`);
    }
    if (inspection.kind === GitWorkspaceKind.RepositoryContainer && inspection.repositories.length === 0) {
      throw new BadRequestException('Nenhum repositório Git encontrado. Selecione a raiz de um repositório ou uma pasta com repositórios em filhos diretos.');
    }
    return inspection;
  }
}
