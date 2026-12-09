import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertUniqueProjectName } from '@/server/shared/domain/resource-name-uniqueness';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';

import { ProjectSystemOneSettingsSchema } from '@/server/shared/hooks/project-system-one-settings.schema';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { HarnessRepositoryPolicyService } from '../services/harness-repository-policy.service';
import { ProjectConfigFileService } from '../services/project-config-file.service';
import { inspectProjectHarnessWorkspaceTransition } from '../services/project-harness-workspace-transition.service';
import { ProjectWorkspacePolicyService } from '../services/project-workspace-policy.service';
import { SyncProjectGitOriginsUseCase } from './sync-project-git-origins.use-case';

export type UpdateProjectInput = {
  id: string;
  name?: string;
  emoji?: string | null;
  description?: string | null;
  localFolderPath?: string | null;
  harnessRepositoryPath?: string | null;
  recordingsTtlDays?: number | null;
  systemOneSettings?: ProjectEntity['systemOneSettings'];
};

@Injectable()
export class UpdateProjectUseCase {
  constructor(
    @InjectPinoLogger(UpdateProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly workspacePolicy?: ProjectWorkspacePolicyService,
    @Optional() private readonly syncProjectGitOriginsUseCase?: SyncProjectGitOriginsUseCase,
    @Optional() private readonly harnessRepositoryPolicy?: HarnessRepositoryPolicyService,
    @Optional() private readonly projectConfig?: ProjectConfigFileService,
  ) {}

  async execute(data: UpdateProjectInput): Promise<ProjectEntity> {
    if (data.name && data.name.length > 100) throw new BadRequestException('Name too long (max 100)');
    this.logger.debug(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const existing = await this.projectRepository.findById(data.id);
      if (!existing) {
        this.logger.warn(`not found id=${data.id}`);
        throw new NotFoundException(`Project ${data.id} not found`);
      }

      if (existing.harnessAdoptionStatus === 'initializing' && (data.localFolderPath !== undefined || data.harnessRepositoryPath !== undefined)) {
        throw new BadRequestException('Aguarde a ativação do Harness antes de alterar sua localização.');
      }

      const { id, ...fields } = data;
      const updateData: Partial<ProjectEntity> = {};

      if (fields.name !== undefined) {
        const trimmedName = fields.name.trim();
        if (!trimmedName || trimmedName.length > 100) throw new BadRequestException('Name must be between 1 and 100 characters');
        assertUniqueProjectName(trimmedName, await this.projectRepository.findAll(), id);
        updateData.name = trimmedName;
      }
      if (fields.emoji !== undefined) {
        updateData.emoji = null;
      }
      if (fields.description !== undefined) {
        updateData.description = fields.description;
      }
      if (fields.localFolderPath !== undefined) {
        updateData.localFolderPath = this.workspacePolicy
          ? await this.workspacePolicy.validateAndNormalize(fields.localFolderPath, { fresh: true })
          : fields.localFolderPath;
      }
      if (fields.harnessRepositoryPath !== undefined) {
        updateData.harnessRepositoryPath = this.harnessRepositoryPolicy
          ? await this.harnessRepositoryPolicy.validateAndNormalize(id, fields.harnessRepositoryPath)
          : fields.harnessRepositoryPath;
      }
      if (fields.recordingsTtlDays !== undefined) {
        updateData.recordingsTtlDays = fields.recordingsTtlDays;
      }
      if (fields.systemOneSettings !== undefined) {
        updateData.systemOneSettings = ProjectSystemOneSettingsSchema.parse(fields.systemOneSettings);
      }
      const harnessTransition =
        fields.localFolderPath !== undefined || fields.harnessRepositoryPath !== undefined
          ? await inspectProjectHarnessWorkspaceTransition(existing, {
              localFolderPath: fields.localFolderPath !== undefined ? updateData.localFolderPath : existing.localFolderPath,
              harnessRepositoryPath: fields.harnessRepositoryPath !== undefined ? updateData.harnessRepositoryPath : existing.harnessRepositoryPath,
            })
          : { orphanedHarnessPath: null, locationChanged: false };
      if (harnessTransition.locationChanged) {
        updateData.harnessSharingEnabled = false;
        updateData.harnessAdoptionStatus = 'not_checked';
      }
      if (Object.keys(updateData).length > 0) {
        await this.projectRepository.update(id, updateData);
      }

      if (fields.localFolderPath !== undefined && this.syncProjectGitOriginsUseCase) {
        await this.syncProjectGitOriginsUseCase.execute(id);
      }

      const updated = await this.projectRepository.findById(id);
      if (!updated) {
        this.logger.error(`error=Project ${id} not found after update`);
        throw new NotFoundException(`Project ${id} not found after update`);
      }
      updated.orphanedHarnessPath = harnessTransition.orphanedHarnessPath;
      if (fields.name !== undefined || fields.description !== undefined) await this.projectConfig?.write(updated);

      this.logger.debug(`completed id=${updated.id}`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
