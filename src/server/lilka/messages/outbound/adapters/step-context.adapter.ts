import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { QueryStepByIdUseCase } from '@/server/lilka/steps/domain/use-cases/query-step-by-id.use-case';
import { isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import { StepContextContract, type TaskStepMessageContext } from '../../domain/contracts/step-context.contract';

@Injectable()
export class StepContextAdapter implements StepContextContract {
  constructor(
    private readonly queryStepByIdUseCase: QueryStepByIdUseCase,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
    private readonly agencyFinalStepService: AgencyFinalStepService,
  ) {}

  async queryTaskStepContext(stepId: string): Promise<TaskStepMessageContext> {
    const step = await this.queryStepByIdUseCase.execute(stepId);
    if (!step) throw new NotFoundException(`Step not found: ${stepId}`);
    const agentId = step.agentId ?? step.agent?.id;
    if (!agentId) throw new BadRequestException(`Step "${step.name}" has no agent configured.`);

    let agencyWorkflow: TaskStepMessageContext['agencyWorkflow'] = null;
    let finalStepId: string | null = null;
    let failStepId: string | null = null;
    let continuousLoop = false;

    if (step.agencyId) {
      try {
        const agency = await this.queryAgencyByIdUseCase.execute(step.agencyId);
        if (agency) {
          continuousLoop = Boolean(agency.continuousLoop);
          finalStepId = this.agencyFinalStepService.resolveFinalStepId(agency.steps ?? []);
          failStepId = this.agencyFinalStepService.resolveFailStepId(agency.steps ?? []);
          agencyWorkflow = {
            name: agency.name,
            description: agency.description,
            members: (agency.steps ?? [])
              .filter((s) => !isTerminalStepKind(s.stepKind))
              .map((s) => ({
                stepId: s.id,
                stepName: s.name,
                stepDescription: s.description ?? null,
                agentName: s.agent?.name ?? 'Unknown Agent',
                allowedNextStepIds: s.allowedNextStepIds ?? [],
              })),
          };
        }
      } catch (_e) {
        // Silently fail if agency cannot be loaded to avoid breaking the core flow
      }
    }

    return {
      id: step.id,
      stationHarness: step.stationConfig?.harness,
      name: step.name,
      description: step.description ?? null,
      agentId,
      agentName: step.agent?.name ?? null,
      agencyId: step.agencyId ?? null,
      parallelParentId: step.parentId ?? null,
      allowedNextStepIds: step.allowedNextStepIds ?? [],
      finalStepId,
      failStepId,
      continuousLoop,
      agencyWorkflow,
    };
  }
}
