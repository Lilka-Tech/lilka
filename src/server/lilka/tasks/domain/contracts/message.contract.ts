import type { StreamInput } from '@/server/lilka/messages/domain/dtos/messages.dto';
import type { DomainStreamChunk } from '@/server/shared/domain/types/stream-chunk.type';

export abstract class MessageContract {
  abstract generateStream(input: StreamInput): AsyncGenerator<DomainStreamChunk, string, unknown>;
}
