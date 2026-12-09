import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { BadRequestException, Injectable } from '@nestjs/common';
import { type GitWorkspaceInspection, GitWorkspaceKind, inspectGitWorkspace } from '@/server/shared/helpers/git-workspace.helper';

/**
 * Defines the on-disk workspace boundary for a project.
 * The user home is reserved for the global profile (`~/.agents`), never a project.
 */
@Injectable()
export class ProjectWorkspacePolicyService {
  async validateAndNormalize(localFolderPath: string | null | undefined, options?: { fresh?: boolean }): Promise<string | null> {
    return (await this.validate(localFolderPath, options)).root;
  }

  async validate(localFolderPath: string | null | undefined, options?: { fresh?: boolean }): Promise<GitWorkspaceInspection> {
    if (!localFolderPath?.trim()) {
      throw new BadRequestException('Selecione a pasta do projeto.');
    }

    let canonicalPath: string;
    try {
      canonicalPath = await realpath(localFolderPath.trim());
    } catch {
      throw new BadRequestException('A pasta selecionada não existe ou não pode ser acessada.');
    }

    const canonicalHome = await realpath(homedir());
    if (canonicalPath === canonicalHome) {
      throw new BadRequestException(
        'A pasta pessoal é reservada ao perfil global (~/.agents). Selecione a raiz de um repositório Git ou uma pasta com repositórios em filhos diretos.',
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
    return inspection;
  }
}
