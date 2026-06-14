import { BadRequestException, Injectable } from '@nestjs/common';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from '@/server/lilka/steps/domain/use-cases/delete-step.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import {
  AgencyImprovementTargetContract,
  type ImprovementAgencyTarget,
  type ImprovementAgencyTargetStep,
} from '../../domain/contracts/improvement-targets.contract';

@Injectable()
export class AgencyImprovementTargetAdapter implements AgencyImprovementTargetContract {
  constructor(
    private readonly agencyRepository: AgencyRepository,
    private readonly stepRepository: StepRepository,
    private readonly updateAgencyUseCase: UpdateAgencyUseCase,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly deleteStepUseCase: DeleteStepUseCase,
  ) {}

  async queryById(id: UUID): Promise<ImprovementAgencyTarget> {
    const agency = await this.agencyRepository.findById(id);
    const steps = await this.stepRepository.findByAgencyIdOrdered(id, false);
    return {
      id: agency.id,
      name: agency.name,
      description: agency.description,
      outputPath: agency.outputPath,
      outputFormat: agency.outputFormat,
      parentAgencyId: agency.parentAgencyId,
      steps: steps.map((step) => ({
        id: step.id,
        name: step.name,
        description: step.description,
        order: step.order,
        agentId: step.agentId,
        subAgencyId: step.subAgencyId,
        parentId: step.parentId,
        isQualityGate: step.isQualityGate,
        returnToStepId: step.returnToStepId,
        maxRetries: step.maxRetries,
        numberOfReexecutions: step.numberOfReexecutions,
      })),
    };
  }

  async updateFlow(
    id: UUID,
    data: {
      name?: string;
      description?: string;
      outputPath?: string | null;
      outputFormat?: string | null;
      steps: ImprovementAgencyTargetStep[];
    },
  ): Promise<ImprovementAgencyTarget> {
    await this.updateAgencyUseCase.execute(id, {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.outputPath !== undefined ? { outputPath: data.outputPath } : {}),
      ...(data.outputFormat !== undefined ? { outputFormat: data.outputFormat as never } : {}),
    });

    await this.replaceSteps(id, data.steps);
    return this.queryById(id);
  }

  private async replaceSteps(agencyId: UUID, proposedSteps: ImprovementAgencyTargetStep[]): Promise<void> {
    if (proposedSteps.length === 0) throw new BadRequestException('proposedChange.steps must include at least one step');

    const currentSteps = await this.stepRepository.findByAgencyIdOrdered(agencyId, false);
    for (const step of currentSteps.slice().sort((a, b) => Number(b.isQualityGate) - Number(a.isQualityGate) || (b.order ?? 0) - (a.order ?? 0))) {
      await this.deleteStepUseCase.execute(step.id);
    }

    const createdIds = new Map<string, UUID>();
    const sortedSteps = proposedSteps.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const regularSteps = sortedSteps.filter((step) => !step.isQualityGate);
    const qualityGateSteps = sortedSteps.filter((step) => step.isQualityGate);

    await this.createResolvableSteps(agencyId, regularSteps, createdIds, false);
    await this.createResolvableSteps(agencyId, qualityGateSteps, createdIds, true);
  }

  private async createResolvableSteps(
    agencyId: UUID,
    steps: ImprovementAgencyTargetStep[],
    createdIds: Map<string, UUID>,
    requireReturnStep: boolean,
  ): Promise<void> {
    const pending = [...steps];

    while (pending.length > 0) {
      const initialLength = pending.length;

      for (let index = 0; index < pending.length; index += 1) {
        const step = pending[index];
        const parentId = this.resolveOptionalStepReference(step.parentId, step.parentKey, createdIds);
        const returnToStepId = this.resolveOptionalStepReference(step.returnToStepId, step.returnToStepKey, createdIds);
        if (step.parentKey && !parentId) continue;
        if (requireReturnStep && step.returnToStepKey && !returnToStepId) continue;

        const created = await this.createStepUseCase.execute({
          agencyId,
          name: this.requiredStepName(step),
          description: step.description ?? undefined,
          order: step.order ?? 0,
          agentId: step.agentId ?? undefined,
          subAgencyId: step.subAgencyId ?? undefined,
          parentId: parentId ?? undefined,
          numberOfReexecutions: step.numberOfReexecutions ?? undefined,
          isQualityGate: step.isQualityGate ?? false,
          returnToStepId: returnToStepId ?? undefined,
          maxRetries: step.maxRetries ?? undefined,
        });

        const key = step.key ?? step.id ?? step.name;
        createdIds.set(key, created.id);
        pending.splice(index, 1);
        index -= 1;
      }

      if (pending.length === initialLength) {
        throw new BadRequestException('proposedChange.steps contains parentKey or returnToStepKey references that cannot be resolved');
      }
    }
  }

  private resolveOptionalStepReference(id: UUID | null | undefined, key: string | null | undefined, createdIds: Map<string, UUID>): UUID | undefined {
    if (id) return id;
    if (key) return createdIds.get(key);
    return undefined;
  }

  private requiredStepName(step: ImprovementAgencyTargetStep): string {
    if (typeof step.name !== 'string' || step.name.trim().length === 0) throw new BadRequestException('proposedChange.steps[].name is required');
    return step.name.trim();
  }
}
