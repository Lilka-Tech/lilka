import type { TextStreamPart, ToolSet } from 'ai';
import type { AppStreamToolApprovalRequest, SubagentStreamEvent } from '../types/stream-events';
import type { StreamInput } from '../types/stream-input.type';

export abstract class MessageServiceContract {
  abstract generateStream(
    input: StreamInput,
  ): AsyncGenerator<
    TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest,
    string,
    unknown
  >;
}
