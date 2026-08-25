import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { isValidGitRemoteUrl } from '@/server/shared/helpers/git-origin-url.helper';
import type { ProjectGitOrigin } from '@/server/shared/schemas/project-snapshot.schema';
import { ProjectRepository } from '../repositories/project.repository';
import { createManualGitOrigin } from '../services/project-git-origins.service';

export type UpdateProjectGitOriginsInput = {
  projectId: string;
  add?: Array<{ name: string; remoteUrl: string; defaultBranch?: string | null }>;
  removeRefs?: string[];
};

@Injectable()
export class UpdateProjectGitOriginsUseCase {
  constructor(
    @InjectPinoLogger(UpdateProjectGitOriginsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {}

  async execute(input: UpdateProjectGitOriginsInput): Promise<ProjectGitOrigin[]> {
    const project = await this.projectRepository.findById(input.projectId);
    if (!project) throw new NotFoundException(`Project not found: ${input.projectId}`);

    let origins = [...(project.gitOrigins ?? [])];
    const removeRefs = new Set(input.removeRefs ?? []);

    if (removeRefs.size > 0) {
      origins = origins.filter((origin) => {
        if (!removeRefs.has(origin.ref)) return true;
        if (origin.source !== 'manual') {
          throw new BadRequestException('Somente origins manuais podem ser removidas.');
        }
        return false;
      });
    }

    for (const item of input.add ?? []) {
      if (!item.name.trim()) throw new BadRequestException('Nome do repositório é obrigatório.');
      if (!isValidGitRemoteUrl(item.remoteUrl)) throw new BadRequestException('URL de repositório inválida.');
      origins.push(createManualGitOrigin(item));
    }

    if (origins.length > 32) {
      throw new BadRequestException('Limite de 32 repositórios remotos por projeto.');
    }

    await this.projectRepository.update(input.projectId, { gitOrigins: origins });
    this.logger.info(`Updated git origins for project ${input.projectId}`);
    return origins;
  }
}
