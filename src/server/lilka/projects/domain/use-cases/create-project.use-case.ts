import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LegacyHookStateMigrationSeed } from '@/server/lilka/hooks/outbound/migration/legacy-hook-state-migration.seed';
import { assertUniqueProjectName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { ProjectDefaultKnowledgeLabContract } from '../contracts/project-default-knowledge-lab.contract';
import { ProjectSystemSeedContract } from '../contracts/project-system-seed.contract';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { ProjectHarnessCreationDetectorService } from '../services/project-harness-creation-detector.service';
import { ProjectWorkspacePolicyService } from '../services/project-workspace-policy.service';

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
    @Optional() private readonly systemSeed?: ProjectSystemSeedContract,
    @Optional() private readonly defaultKnowledgeLab?: ProjectDefaultKnowledgeLabContract,
    @Optional() private readonly hookDefaults?: LegacyHookStateMigrationSeed,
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
      const localFolderPath = this.workspacePolicy
        ? await this.workspacePolicy.validateAndNormalize(data.localFolderPath, { fresh: true })
        : (data.localFolderPath ?? null);
      const harnessDiscovery = localFolderPath && this.harnessDetector ? await this.harnessDetector.inspect(localFolderPath) : null;
      const project = await this.projectRepository.create({
        name: trimmedName,
        emoji: null,
        description: data.description ?? null,
        localFolderPath,
        recordingsTtlDays: data.recordingsTtlDays ?? null,
        harnessAdoptionStatus: harnessDiscovery?.status ?? 'not_checked',
      });
      project.harnessDiscovery = harnessDiscovery;
      await this.hookDefaults?.ensureProjectDefaults(project.id);
      if (this.systemSeed) {
        try {
          await this.systemSeed.seedForProject(project.id);
        } catch (error) {
          // Non-fatal: the project is usable and the idempotent bootstrap seed reconciles the
          // mandatory system agencies on the next app start. Logged at error level for visibility.
          this.logger.error(`Failed to seed system agencies for project ${project.id}; will be reconciled on next bootstrap: ${error}`);
        }
      }
      if (this.defaultKnowledgeLab) {
        try {
          await this.defaultKnowledgeLab.ensureForProject(project.id);
        } catch (error) {
          // Non-fatal: the idempotent default-lab migration reconciles the missing default lab on
          // the next app start. Logged at error level for visibility.
          this.logger.error(`Failed to ensure default Knowledge Lab for project ${project.id}; will be reconciled on next bootstrap: ${error}`);
        }
      }
      return project;
    });
    this.logger.debug('completed');
    return result;
  }
}
