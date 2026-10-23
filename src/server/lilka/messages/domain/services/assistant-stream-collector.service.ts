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
    onChunk?: (chunk: MessageStreamChunk) => Promise<void | MessageStreamChunk> | void | MessageStreamChunk,
    onText?: (text: string) => Promise<void> | void,
  ): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    while (true) {
      const next = await stream.next();
      if (next.done) return next.value;
      const forwarded = (await onChunk?.(next.value)) ?? next.value;
      const text = this.accumulateText(forwarded);
      if (text) await onText?.(text);
      yield forwarded;
    }
  }

  async collect(
    stream: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>,
    onChunk?: (chunk: MessageStreamChunk) => Promise<void | MessageStreamChunk> | void | MessageStreamChunk,
    onText?: (text: string) => Promise<void> | void,
  ): Promise<AssistantGenerationResult> {
    while (true) {
      const next = await stream.next();
      if (next.done) return next.value;
      await onChunk?.(next.value);
      const text = this.accumulateText(next.value);
      if (text) await onText?.(text);
    }
  }
}
