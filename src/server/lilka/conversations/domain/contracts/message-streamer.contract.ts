import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import type { MessageStreamEvent, MessageStreamInput } from '../dtos/conversation.dto';

export abstract class MessageStreamerContract {
  abstract generateStream(input: MessageStreamInput): AsyncGenerator<DomainStreamChunk | MessageStreamEvent, string, unknown>;
}
