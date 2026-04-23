import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import type { WorkspaceContext } from '../dtos/messages.dto';
import type { MessageEntity } from '../entities/message.entity';
import type { AgentSnapshot } from '../types/agent-snapshot.type';
import type { ModelSnapshot } from '../types/model-snapshot.type';
import type { ParsedUserPrompt } from '../types/parsed-user-prompt.type';
import type { SubagentStreamEvent } from '../types/stream-events';
import type { UserSettingsSnapshot } from '../types/user-settings-snapshot.type';

export abstract class AiContract {
  abstract generateStream(data: {
    agent: AgentSnapshot;
    userSettings: UserSettingsSnapshot;
    parsedPrompt: ParsedUserPrompt[];
    history: MessageEntity[];
    model: ModelSnapshot;
    context?: WorkspaceContext;
    taskId: string;
  }): AsyncGenerator<DomainStreamChunk | SubagentStreamEvent, string, unknown>;
}
