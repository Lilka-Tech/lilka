import { Injectable } from '@nestjs/common';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

@Injectable()
export class AssistantStreamCollectorService {
  accumulateText(chunk: MessageStreamChunk): string {
    if (chunk.type !== 'text-delta') return '';
    return chunk.text;
  }

  async *forward(
    stream: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>,
    onChunk?: (chunk: MessageStreamChunk) => void,
    onText?: (text: string) => void,
  ): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    while (true) {
      const next = await stream.next();
      if (next.done) return next.value;
      onChunk?.(next.value);
      const text = this.accumulateText(next.value);
      if (text) onText?.(text);
      yield next.value;
    }
  }

  async collect(
    stream: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>,
    onChunk?: (chunk: MessageStreamChunk) => void,
    onText?: (text: string) => void,
  ): Promise<AssistantGenerationResult> {
    while (true) {
      const next = await stream.next();
      if (next.done) return next.value;
      onChunk?.(next.value);
      const text = this.accumulateText(next.value);
      if (text) onText?.(text);
    }
  }
}
