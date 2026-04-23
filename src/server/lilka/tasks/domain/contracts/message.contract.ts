import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import type { MessageStreamInput } from '../types/message-stream-input.type';

export abstract class MessageContract {
  abstract generateStream(input: MessageStreamInput): AsyncGenerator<DomainStreamChunk, string, unknown>;
}
