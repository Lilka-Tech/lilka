import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { BadRequestException, Injectable } from '@nestjs/common';
import { allowAnyCliWorkspace } from '@/server/shared/helpers/cli-runtime-flags.helper';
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
    const canonicalPath = await this.resolveCanonicalFolderPath(localFolderPath);
    const allowAnyWorkspace = allowAnyCliWorkspace();

    if (!allowAnyWorkspace) {
      await this.assertNotHomeDirectory(canonicalPath);
    }

    const inspection = await this.inspectWorkspaceOrThrow(canonicalPath, options?.fresh);

    if (!allowAnyWorkspace && inspection.kind === GitWorkspaceKind.SingleRepository && inspection.repositories[0] !== canonicalPath) {
      throw new BadRequestException(`Selecione a raiz do repositório Git: ${inspection.repositories[0]}`);
    }
    return inspection;
  }

  private async resolveCanonicalFolderPath(localFolderPath: string | null | undefined): Promise<string> {
    const trimmed = localFolderPath?.trim();
    if (!trimmed) {
      throw new BadRequestException('Selecione a pasta do projeto.');
    }
    try {
      return await realpath(trimmed);
    } catch {
      throw new BadRequestException('A pasta selecionada não existe ou não pode ser acessada.');
    }
  }

  private async assertNotHomeDirectory(canonicalPath: string): Promise<void> {
    const canonicalHome = await realpath(homedir());
    if (canonicalPath === canonicalHome) {
      throw new BadRequestException(
        'A pasta pessoal é reservada ao perfil global (~/.agents). Selecione a raiz de um repositório Git ou uma pasta com repositórios em filhos diretos.',
      );
    }
  }

  private async inspectWorkspaceOrThrow(canonicalPath: string, fresh?: boolean): Promise<GitWorkspaceInspection> {
    try {
      return await inspectGitWorkspace(canonicalPath, { fresh });
    } catch {
      throw new BadRequestException('Não foi possível inspecionar os repositórios Git da pasta selecionada.');
    }
  }
}
