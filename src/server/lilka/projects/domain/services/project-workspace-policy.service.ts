import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { promisify } from 'node:util';
import { BadRequestException, Injectable } from '@nestjs/common';

const execFileAsync = promisify(execFile);

/**
 * Defines the repository boundary accepted by project-scoped workspaces.
 * The home project is the sole non-Git exception; every other project must
 * point at the canonical root of a Git repository, never at a subdirectory.
 */
@Injectable()
export class ProjectWorkspacePolicyService {
  async validateAndNormalize(localFolderPath: string | null | undefined): Promise<string | null> {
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
    if (canonicalPath === canonicalHome) return canonicalPath;

    let repositoryRoot: string;
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--show-toplevel'], {
        cwd: canonicalPath,
        encoding: 'utf8',
        maxBuffer: 1024 * 1024,
      });
      repositoryRoot = await realpath(stdout.trim());
    } catch {
      throw new BadRequestException('A pasta selecionada precisa ser um repositório Git válido.');
    }

    if (repositoryRoot !== canonicalPath) {
      throw new BadRequestException(`Selecione a raiz do repositório Git: ${repositoryRoot}`);
    }

    return canonicalPath;
  }
}
