import type { TextStreamPart, ToolSet } from 'ai';
import type {
  AppStreamToolApprovalRequest,
  SubagentStreamEvent,
} from '@/server/lilka/messages/domain/types/stream-events';
import type { StreamInput } from '@/server/lilka/messages/domain/types/stream-input.type';

export abstract class MessageContract {
  abstract generateStream(
    input: StreamInput,
  ): AsyncGenerator<
    TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest,
    string,
    unknown
  >;
}
