import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { assertUniqueProjectName } from '@/server/shared/domain/resource-name-uniqueness';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { ProjectDefaultKnowledgeLabContract } from '../contracts/project-default-knowledge-lab.contract';
import { ProjectHarnessAdoptionContract } from '../contracts/project-harness-adoption.contract';
import { ProjectSystemSeedContract } from '../contracts/project-system-seed.contract';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { ProjectHarnessCreationDetectorService } from '../services/project-harness-creation-detector.service';
import { ProjectWorkspacePolicyService } from '../services/project-workspace-policy.service';

export interface ProjectPermissionsSeeder {
  seedForProject(projectId: string): Promise<void>;
}

export const PROJECT_PERMISSIONS_SEEDER = Symbol('PROJECT_PERMISSIONS_SEEDER');

export type CreateProjectInput = {
  name: string;
  emoji?: string;
  description?: string;
  localFolderPath?: string | null;
  recordingsTtlDays?: number | null;
};

@Injectable()
export class CreateProjectUseCase {
  constructor(
    @InjectPinoLogger(CreateProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly workspacePolicy?: ProjectWorkspacePolicyService,
    @Optional() private readonly harnessDetector?: ProjectHarnessCreationDetectorService,
    @Optional() private readonly defaultKnowledgeLab?: ProjectDefaultKnowledgeLabContract,
    @Optional() private readonly hookDefaults?: ProjectHookDefaultsService,
    @Optional() private readonly systemSeed?: ProjectSystemSeedContract,
    @Optional() private readonly harnessAdoption?: ProjectHarnessAdoptionContract,
    @Optional()
    @Inject(PROJECT_PERMISSIONS_SEEDER)
    private readonly permissionsSeeder?: ProjectPermissionsSeeder,
  ) {}

  async execute(data: CreateProjectInput, actorId?: string | null): Promise<Result<ProjectEntity>> {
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
      const localFolderPath = this.workspacePolicy
        ? await this.workspacePolicy.validateAndNormalize(data.localFolderPath, { fresh: true })
        : (data.localFolderPath ?? null);
      const harnessDiscovery = localFolderPath && this.harnessDetector ? await this.harnessDetector.inspect(localFolderPath) : null;
      let project = await this.projectRepository.create({
        // Identity is supplied by the trusted desktop context, never public input.
        ownerId: actorId ?? null,
        name: trimmedName,
        emoji: null,
        description: data.description ?? null,
        localFolderPath,
        recordingsTtlDays: data.recordingsTtlDays ?? null,
        harnessAdoptionStatus: harnessDiscovery?.status ?? 'not_checked',
      });
      let effectiveDiscovery = harnessDiscovery;
      if (harnessDiscovery?.status === 'pending_review' && this.harnessAdoption) {
        try {
          const adoption = await this.harnessAdoption.ensureSharingFromDisk(project.id);
          const refreshed = await this.projectRepository.findById(project.id);
          if (refreshed) project = refreshed;
          if (adoption.enabled && project.harnessAdoptionStatus === 'adopted') {
            effectiveDiscovery = {
              ...harnessDiscovery,
              status: 'adopted',
              resourceCounts: adoption.status?.resourceCounts ?? harnessDiscovery.resourceCounts,
              diagnostics: adoption.status?.error ? [...harnessDiscovery.diagnostics, adoption.status.error] : harnessDiscovery.diagnostics,
            };
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.error(`Failed to auto-import .agents/ harness for project ${project.id}: ${message}`);
          effectiveDiscovery = {
            ...harnessDiscovery,
            diagnostics: [...harnessDiscovery.diagnostics, message],
          };
        }
      }
      if (this.systemSeed) {
        try {
          await this.systemSeed.seedForProject(project.id);
        } catch (error) {
          this.logger.error(`Failed to seed default project lilkagent for project ${project.id}: ${error}`);
        }
      }
      await this.seedDefaultProjectPermissions(project.id);
      await this.hookDefaults?.ensureProjectDefaults(project.id);
      if (this.defaultKnowledgeLab) {
        try {
          await this.defaultKnowledgeLab.ensureForProject(project.id);
        } catch (error) {
          // Non-fatal: the idempotent default-lab migration reconciles the missing default lab on
          // the next app start. Logged at error level for visibility.
          this.logger.error(`Failed to ensure default Knowledge Lab for project ${project.id}; will be reconciled on next bootstrap: ${error}`);
        }
      }
      const latest = typeof this.projectRepository.findById === 'function' ? await this.projectRepository.findById(project.id) : null;
      if (latest) project = latest;
      project.harnessDiscovery = effectiveDiscovery;
      return project;
    });
    this.logger.debug('completed');
    return result;
  }

  private async seedDefaultProjectPermissions(projectId: string): Promise<void> {
    if (!this.permissionsSeeder) return;
    try {
      await this.permissionsSeeder.seedForProject(projectId);
    } catch (error) {
      this.logger.error(`Failed to seed default project lilkagent permissions for project ${projectId}: ${error}`);
    }
  }
}
