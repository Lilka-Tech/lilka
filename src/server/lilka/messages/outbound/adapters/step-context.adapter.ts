import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { QueryStepByIdUseCase } from '@/server/lilka/steps/domain/use-cases/query-step-by-id.use-case';
import { StepContextContract, type TaskStepMessageContext } from '../../domain/contracts/step-context.contract';

@Injectable()
export class StepContextAdapter implements StepContextContract {
  constructor(private readonly queryStepByIdUseCase: QueryStepByIdUseCase) {}

  async queryTaskStepContext(stepId: string): Promise<TaskStepMessageContext> {
    const step = await this.queryStepByIdUseCase.execute(stepId);
    if (!step) throw new NotFoundException(`Step not found: ${stepId}`);
    const agentId = step.agentId ?? step.agent?.id;
    if (!agentId) throw new BadRequestException(`Step "${step.name}" has no agent configured.`);

    return {
      id: step.id,
      name: step.name,
      description: step.description ?? null,
      agentId,
      agentName: step.agent?.name ?? null,
      agencyId: step.agencyId ?? null,
    };
  }
}
