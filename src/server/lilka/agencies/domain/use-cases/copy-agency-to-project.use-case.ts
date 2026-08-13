import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectAgencyLinkContract } from '../contracts/project-agency-link.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class CopyAgencyToProjectUseCase {
  constructor(
    @InjectPinoLogger(CopyAgencyToProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly updateStepUseCase: UpdateStepUseCase,
    @Optional()
    @Inject(ProjectAgencyLinkContract)
    private readonly projectAgencyLinkContract?: ProjectAgencyLinkContract,
  ) {}

  async execute(agencyId: UUID, targetProjectId: UUID): Promise<AgencyEntity> {
    this.logger.info(`Copying agency ${agencyId} to project ${targetProjectId}`);

    const source = await this.agencyRepository.findById(agencyId);

    const copy = await this.agencyRepository.create({
      name: source.name,
      description: source.description,
      emoji: source.emoji,
      outputPath: source.outputPath,
      outputFormat: source.outputFormat,
      projectId: targetProjectId,
    });

    // Clone steps, mapping old step IDs to new ones
    const stepIdMap = new Map<UUID, UUID>();

    // Sort steps by order for deterministic creation
    const sortedSteps = [...(source.steps ?? [])].sort((a, b) => a.order - b.order);

    // First pass: create steps without parent references
    for (const step of sortedSteps) {
      if (step.parentId) continue; // Skip children, they will be created with their parent

      const newStep = await this.createStepUseCase.execute({
        agencyId: copy.id,
        name: step.name,
        description: step.description ?? undefined,
        order: step.order,
        agentId: step.agentId ?? undefined,
        subAgencyId: step.subAgencyId ?? undefined,
        maxRetries: step.maxRetries,
        numberOfReexecutions: step.numberOfReexecutions ?? undefined,
        stepKind: step.stepKind,
      });
      stepIdMap.set(step.id, newStep.id);
    }

    // Second pass: create child steps (parallel children)
    for (const step of sortedSteps) {
      if (!step.parentId) continue;

      const newParentId = stepIdMap.get(step.parentId);
      if (!newParentId) continue;

      const newStep = await this.createStepUseCase.execute({
        agencyId: copy.id,
        name: step.name,
        description: step.description ?? undefined,
        order: step.order,
        agentId: step.agentId ?? undefined,
        subAgencyId: step.subAgencyId ?? undefined,
        parentId: newParentId,
        maxRetries: step.maxRetries,
        numberOfReexecutions: step.numberOfReexecutions ?? undefined,
        stepKind: step.stepKind,
      });
      stepIdMap.set(step.id, newStep.id);
    }

    // Third pass: update allowedNextStepIds with new IDs
    for (const step of sortedSteps) {
      if (!step.allowedNextStepIds || step.allowedNextStepIds.length === 0) continue;

      const newStepId = stepIdMap.get(step.id);
      if (!newStepId) continue;

      const mappedNextIds = step.allowedNextStepIds.map((oldId) => stepIdMap.get(oldId as UUID)).filter((id): id is UUID => Boolean(id));

      if (mappedNextIds.length > 0) {
        await this.updateStepUseCase.execute({
          id: newStepId,
          allowedNextStepIds: mappedNextIds,
        });
      }
    }

    this.logger.info(`Agency ${agencyId} copied to project ${targetProjectId} as ${copy.id}`);

    if (this.projectAgencyLinkContract) {
      await this.projectAgencyLinkContract.linkAgencyToProject(targetProjectId, copy.id as UUID);
    }

    return await this.agencyRepository.findById(copy.id);
  }
}
