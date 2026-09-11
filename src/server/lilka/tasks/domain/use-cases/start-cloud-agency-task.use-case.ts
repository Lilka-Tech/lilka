import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { AgencyContract } from '../contracts/agency.contract';
import { type CloudAgencyTaskPayload, CloudPlatformContract } from '../contracts/cloud-platform.contract';
import { StepPreparationService } from '../services/step-preparation.service';
import { TaskExecutionVenueService } from '../services/task-execution-venue.service';
import type { CreateTaskInput } from '../types/task.types';

@Injectable()
export class StartCloudAgencyTaskUseCase {
  constructor(
    @InjectPinoLogger(StartCloudAgencyTaskUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyService: AgencyContract,
    private readonly stepPrep: StepPreparationService,
    private readonly venueService: TaskExecutionVenueService,
    private readonly cloudPlatform: CloudPlatformContract,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
  ) {}

  async execute(data: CreateTaskInput): Promise<CloudAgencyTaskPayload> {
    if (data.type !== TaskType.AGENCY || !data.agencyId) {
      throw new BadRequestException('Cloud dispatch requires an agency task');
    }
    if (!data.projectId?.trim()) {
      throw new BadRequestException('projectId is required for cloud agency tasks');
    }

    const project = await this.projects.findOne({ where: { id: data.projectId } });
    if (!project?.remoteId?.trim() || !project.syncEnabled) {
      throw new BadRequestException('Cloud agency tasks require a synced project with a remote api_project id');
    }

    const agency = await this.agencyService.queryAgencyById(data.agencyId);
    if (!agency) throw new BadRequestException(`Agency ${data.agencyId} not found`);

    const venue = this.venueService.resolve(data, { cloudEnabled: agency.cloudEnabled ?? true });
    if (venue !== 'cloud') {
      throw new BadRequestException('Task is not configured for cloud execution');
    }

    await this.assertAgencyHasExecutableSteps(agency);

    const auth = data.platformAuth!;
    const payload: Record<string, unknown> = {
      input: data.input ?? '',
      attachments: data.attachments ?? [],
      startStepId: data.startStepId ?? data.stepId ?? null,
      targetStepId: data.targetStepId ?? null,
      dependsOnTaskId: data.dependsOnTaskId ?? null,
      workspace: data.workspace ?? null,
    };

    const cloudTask = await this.cloudPlatform.startAgencyTask({
      agencyId: data.agencyId,
      projectId: project.remoteId,
      idempotencyKey: `desktop:${randomUUID()}`,
      payload,
      auth: {
        accessToken: auth.accessToken,
        tenantId: auth.tenantId,
      },
    });

    this.logger.info(`cloudTaskId="${cloudTask.id}" cloudRunId="${cloudTask.cloudRunId}" agencyId="${data.agencyId}"`);
    return cloudTask;
  }

  private async assertAgencyHasExecutableSteps(agency: {
    name: string;
    steps?: import('@/server/shared/types/agency.type').SharedAgencyStep[];
  }): Promise<void> {
    const rootSteps = this.stepPrep.rootExecutableSteps(this.stepPrep.prepareExecutableSteps(agency.steps ?? []));
    if (rootSteps.length === 0) {
      throw new BadRequestException(
        `Agency "${agency.name}" has no executable steps. Assign agents, sub-agencies, or parallel branches before creating tasks.`,
      );
    }
  }
}
