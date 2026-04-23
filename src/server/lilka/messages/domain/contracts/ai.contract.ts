import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import type { WorkspaceContext } from '../dtos/messages.dto';
import type { MessageEntity } from '../entities/message.entity';
import type { AgentSnapshot } from '../dtos/messages.dto';
import type { ModelSnapshot } from '../dtos/messages.dto';
import type { ParsedUserPrompt } from '../dtos/messages.dto';
import type { SubagentStreamEvent } from '../dtos/messages.dto';
import type { UserSettingsSnapshot } from '../dtos/messages.dto';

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
