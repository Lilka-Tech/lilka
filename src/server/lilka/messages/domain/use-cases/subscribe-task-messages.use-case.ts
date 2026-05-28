import { Injectable } from '@nestjs/common';
import { MessageStreamService, type TaskMessageStreamChunk } from '../services/message-stream.service';

@Injectable()
export class SubscribeTaskMessagesUseCase {
  constructor(private readonly messageStream: MessageStreamService) {}

  execute(taskId: string, signal?: AbortSignal): AsyncIterable<TaskMessageStreamChunk> {
    return this.messageStream.subscribeToTaskMessages(taskId, signal);
  }
}
