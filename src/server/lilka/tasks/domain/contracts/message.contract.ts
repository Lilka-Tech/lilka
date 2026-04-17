import type { StreamInput } from '@/server/lilka/messages/domain/types/stream-input.type';
import type { MessageStreamChunk } from '../types/stream-chunk.type';

export abstract class MessageContract {
  abstract generateStream(input: StreamInput): AsyncGenerator<MessageStreamChunk, string, unknown>;
}
