import type { CallSettings, ModelMessage, TextStreamPart, ToolSet } from 'ai';
import type { AppStreamToolApprovalRequest, SubagentStreamEvent } from '../types/stream-events';
import type { WorkspaceContext } from '../types/workspace-context.type';

export abstract class AiContract {
  abstract generateStream(data: {
    agent: any;
    settings: CallSettings;
    message: ModelMessage[];
    model: any;
    context?: WorkspaceContext;
    taskId: string;
  }): AsyncGenerator<
    TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest,
    string,
    unknown
  >;
}
