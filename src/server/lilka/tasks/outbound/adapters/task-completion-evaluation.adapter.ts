import { Injectable } from '@nestjs/common';
import { SignalEvaluatorService } from '@/server/lilka/improvements/domain/services/signal-evaluator.service';
import type { UUID } from '@/server/shared/types/uuid';
import { TaskCompletionEvaluationContract } from '../../domain/contracts/task-completion-evaluation.contract';

@Injectable()
export class TaskCompletionEvaluationAdapter implements TaskCompletionEvaluationContract {
  constructor(private readonly signalEvaluatorService: SignalEvaluatorService) {}

  async evaluateCompletedTask(taskId: string): Promise<void> {
    await this.signalEvaluatorService.evaluateTask(taskId as UUID);
  }
}
