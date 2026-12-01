import { Injectable } from '@nestjs/common';
import { MessageQueryService } from '@/server/lilka/messages/domain/services/message-query.service';
import { GenerationMetricsSchema } from '@/server/shared/schemas/generation-metrics.schema';
import type { UUID } from '@/server/shared/types/uuid';
import { MessageQueryContract } from '../../domain/contracts/message-query.contract';
import type { TaskExecutionMessage } from '../../domain/dtos/task-execution.dto';

@Injectable()
export class MessageQueryAdapter implements MessageQueryContract {
  constructor(private readonly messageQueryService: MessageQueryService) {}

  async queryTaskHistory(taskId: string): Promise<TaskExecutionMessage[]> {
    const messages = await this.messageQueryService.queryTaskHistory(taskId as UUID);
    return messages.map((message) => ({
      id: message.id,
      taskId: message.taskId ?? null,
      stepId: message.stepId ?? null,
      role: message.role,
      content: message.content as unknown,
      input: message.input ?? null,
      output: message.output ?? null,
      streamParts: Array.isArray(message.streamParts) ? (message.streamParts as TaskExecutionMessage['streamParts']) : null,
      usage: message.usage as TaskExecutionMessage['usage'],
      generationMetrics: GenerationMetricsSchema.safeParse(message.providerMetadata?.lilkaGenerationMetrics).data,
      finishReason: message.finishReason ?? null,
      createdAt: message.createdAt,
    }));
  }
}
