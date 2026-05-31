import { Injectable } from '@nestjs/common';
import { CreateImprovementSignalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-signal.use-case';
import { ImprovementSignalType } from '@/server/shared/enums/improvements/improvement-signal-type.enum';
import { TaskImprovementSignalContract, type TaskImprovementSignalInput } from '../../domain/contracts/improvement-signal.contract';

@Injectable()
export class ImprovementSignalAdapter implements TaskImprovementSignalContract {
  constructor(private readonly createImprovementSignalUseCase: CreateImprovementSignalUseCase) {}

  createStepValidationSignal(input: TaskImprovementSignalInput): Promise<unknown> {
    return this.createImprovementSignalUseCase.execute({
      type: ImprovementSignalType.STEP_VALIDATION,
      scopeType: input.scopeType,
      scopeId: input.scopeId,
      content: input.content,
      source: input.source,
      taskId: input.taskId,
      stepId: input.stepId,
      metadata: input.metadata,
    });
  }
}
