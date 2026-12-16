import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, parse as parsePath, relative, resolve } from 'node:path';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { hasDotAgentsProjectRoot } from '@/server/shared/dotagents/dotagents-project-config.schema';
import { HARNESS_DIRECTORY_NAME } from '@/server/shared/schemas/harness-git.schema';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

/**
 * Enforces the strict 1:1 harness location model:
 *
 * - A project has at most one harness location — either the embedded
 *   `<localFolderPath>/.agents` folder or a dedicated external repository.
 * - A dedicated repository is used by at most one project.
 *
 * Returns the normalized (canonical) path to persist, or `null` to clear the
 * dedicated link and fall back to the embedded `.agents` model.
 */
@Injectable()
export class HarnessRepositoryPolicyService {
  constructor(private readonly projects: ProjectRepository) {}

  async validateAndNormalize(projectId: string, harnessRepositoryPath: string | null | undefined): Promise<string | null> {
    const raw = harnessRepositoryPath?.trim();
    if (!raw) return null;

    const project = await this.projects.findById(projectId);
    const localFolderPath = project?.localFolderPath?.trim();
    const candidate = isAbsolute(raw) || !localFolderPath ? raw : resolve(localFolderPath, raw);

    let canonicalPath: string;
    try {
      canonicalPath = await realpath(candidate);
    } catch {
      throw new BadRequestException('A pasta do repositório de harness não existe ou não pode ser acessada.');
    }

    this.assertSafeRoot(canonicalPath);

    const owner = await this.projects.findByHarnessRepositoryPath(canonicalPath);
    if (owner && owner.id !== projectId) {
      throw new ConflictException('Este repositório de harness já está vinculado a outro projeto. Cada harness pertence a um único projeto.');
    }

    if (localFolderPath) {
      const canonicalWorkspace = await realpath(localFolderPath).catch(() => null);
      if (canonicalWorkspace) {
        if (canonicalPath === canonicalWorkspace) {
          throw new BadRequestException('A pasta de controle não pode ser a própria raiz do projeto.');
        }
        // Pointing at the default `<project>/.agents` means the embedded layout,
        // which is represented as no dedicated harness path.
        if (canonicalPath === join(canonicalWorkspace, HARNESS_DIRECTORY_NAME)) return null;
        // A subfolder inside the project is a valid agent control folder
        // (Option A); agents read and write it directly.
        if (this.isInside(canonicalPath, canonicalWorkspace)) return canonicalPath;
        // Outside the workspace, it is a dedicated harness repository. It must
        // not duplicate an already configured embedded harness.
        const embeddedConfigured = await this.hasEmbeddedHarness({ localFolderPath: canonicalWorkspace });
        if (embeddedConfigured) {
          throw new ConflictException(
            'O projeto já possui um harness embutido em `.agents`. Remova-o antes de vincular um repositório de harness dedicado — um projeto só pode ter um harness.',
          );
        }
      }
    }

    return canonicalPath;
  }

  /** Reject clearly unsafe roots: filesystem/home roots and their equivalents. */
  private assertSafeRoot(canonicalPath: string): void {
    const root = parsePath(canonicalPath).root;
    if (canonicalPath === root) {
      throw new BadRequestException('Selecione uma pasta específica para o repositório de harness, não a raiz do sistema de arquivos.');
    }
    if (canonicalPath === homedir()) {
      throw new BadRequestException('O repositório de harness não pode ser a pasta pessoal (home). Selecione uma pasta dedicada.');
    }
  }

  /** True when `child` is a strict descendant of `parent`. */
  private isInside(child: string, parent: string): boolean {
    const rel = relative(parent, child);
    return Boolean(rel) && !rel.startsWith('..') && !parsePath(rel).root;
  }

  /** True when the project already has an embedded portable harness configured under `.agents`. */
  async hasEmbeddedHarness(project: Pick<ProjectEntity, 'localFolderPath'>): Promise<boolean> {
    const localFolderPath = project.localFolderPath?.trim();
    if (!localFolderPath) return false;
    return hasDotAgentsProjectRoot(join(localFolderPath, HARNESS_DIRECTORY_NAME));
  }
}
