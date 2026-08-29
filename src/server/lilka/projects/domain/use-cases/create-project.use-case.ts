import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';

import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { ProjectWorkspacePolicyService } from '../services/project-workspace-policy.service';

export type CreateProjectInput = {
  name: string;
  emoji?: string;
  description?: string;
  localFolderPath?: string | null;
  recordingsTtlDays?: number | null;
  useRtk?: boolean;
};

@Injectable()
export class CreateProjectUseCase {
  constructor(
    @InjectPinoLogger(CreateProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly workspacePolicy?: ProjectWorkspacePolicyService,
  ) {}

  async execute(data: CreateProjectInput): Promise<Result<ProjectEntity>> {
    this.logger.debug(`input=${JSON.stringify({ name: data.name })}`);
    const result = await ResultHelper.execute(async () => {
      if (!data.name || data.name.length > 100) {
        throw new BadRequestException('Project name must be between 1 and 100 characters');
      }
      if (data.description && data.description.length > 500) {
        throw new BadRequestException('Project description must be at most 500 characters');
      }
      // The optional fallback keeps direct legacy use-case construction working
      // while Nest always injects and enforces the production policy.
      const localFolderPath = this.workspacePolicy ? await this.workspacePolicy.validateAndNormalize(data.localFolderPath) : (data.localFolderPath ?? null);
      return this.projectRepository.create({
        name: data.name,
        emoji: null,
        description: data.description ?? null,
        localFolderPath,
        recordingsTtlDays: data.recordingsTtlDays ?? null,
        useRtk: data.useRtk ?? false,
      });
    });
    this.logger.debug('completed');
    return result;
  }
}
