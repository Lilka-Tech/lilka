import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertUniqueProjectName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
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
      const trimmedName = data.name.trim();
      assertUniqueProjectName(trimmedName, await this.projectRepository.findAll());
      const localFolderPath = this.workspacePolicy ? await this.workspacePolicy.validateAndNormalize(data.localFolderPath) : (data.localFolderPath ?? null);
      return await this.projectRepository.create({
        name: trimmedName,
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
