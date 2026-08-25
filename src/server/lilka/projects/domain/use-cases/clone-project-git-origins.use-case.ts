import * as fs from 'node:fs/promises';
import path from 'node:path';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { cloneGitRepository } from '@/server/shared/helpers/git-origin-url.helper';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import type { ProjectGitOrigin } from '@/server/shared/schemas/project-snapshot.schema';
import { ProjectRepository } from '../repositories/project.repository';
import { UpdateProjectUseCase } from './update-project.use-case';

export type CloneProjectGitOriginsInput = {
  projectId: string;
  parentPath: string;
  originRefs?: string[];
  setWorkspace?: boolean;
};

export type CloneProjectGitOriginsResult = {
  cloned: Array<{ ref: string; path: string; name: string }>;
  errors: Array<{ ref: string; name: string; message: string }>;
  localFolderPath: string | null;
};

@Injectable()
export class CloneProjectGitOriginsUseCase {
  constructor(
    @InjectPinoLogger(CloneProjectGitOriginsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly updateProjectUseCase: UpdateProjectUseCase,
  ) {}

  async execute(input: CloneProjectGitOriginsInput): Promise<CloneProjectGitOriginsResult> {
    const project = await this.projectRepository.findById(input.projectId);
    if (!project) throw new NotFoundException(`Project not found: ${input.projectId}`);

    const origins = project.gitOrigins ?? [];
    if (origins.length === 0) {
      throw new BadRequestException('Nenhum repositório remoto atrelado a este projeto.');
    }

    const parentPath = path.resolve(input.parentPath.trim());
    await fs.mkdir(parentPath, { recursive: true });

    const selected =
      input.originRefs && input.originRefs.length > 0 ? origins.filter((origin) => input.originRefs?.includes(origin.ref)) : origins;

    if (selected.length === 0) {
      throw new BadRequestException('Nenhum repositório selecionado para download.');
    }

    const cloned: CloneProjectGitOriginsResult['cloned'] = [];
    const errors: CloneProjectGitOriginsResult['errors'] = [];
    const usedNames = new Set<string>();

    for (const origin of selected) {
      const destination = this.resolveDestination(parentPath, origin.name, usedNames);
      try {
        await cloneGitRepository(origin.remoteUrl, destination);
        cloned.push({ ref: origin.ref, path: destination, name: origin.name });
      } catch (error) {
        errors.push({
          ref: origin.ref,
          name: origin.name,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    let localFolderPath: string | null = project.localFolderPath ?? null;
    if (input.setWorkspace !== false && cloned.length > 0 && (!localFolderPath || isHomeProjectPath(localFolderPath))) {
      localFolderPath = cloned.length === 1 ? cloned[0].path : parentPath;
      await this.updateProjectUseCase.execute({ id: input.projectId, localFolderPath });
    }

    this.logger.info(`Cloned ${cloned.length} repo(s) for project ${input.projectId}`);
    return { cloned, errors, localFolderPath };
  }

  private resolveDestination(parentPath: string, name: string, usedNames: Set<string>): string {
    const safeBase = name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'repo';
    let candidate = safeBase;
    let suffix = 2;
    while (usedNames.has(candidate)) {
      candidate = `${safeBase}-${suffix}`;
      suffix += 1;
    }
    usedNames.add(candidate);
    return path.join(parentPath, candidate);
  }
}
