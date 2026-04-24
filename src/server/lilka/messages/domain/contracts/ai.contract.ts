import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import type { AgentSnapshot, ModelSnapshot, ParsedUserPrompt, SubagentStreamEvent, UserSettingsSnapshot, WorkspaceContext } from '../dtos/messages.dto';
import type { MessageEntity } from '../entities/message.entity';

export abstract class AiContract {
  abstract generateStream(data: {
    agent: AgentSnapshot;
    userSettings: UserSettingsSnapshot;
    parsedPrompt: ParsedUserPrompt[];
    history: MessageEntity[];
    model: ModelSnapshot;
    context?: WorkspaceContext;
    taskId: string;
    abortSignal?: AbortSignal;
  }): AsyncGenerator<DomainStreamChunk | SubagentStreamEvent, string, unknown>;
}
