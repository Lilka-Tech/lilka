import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { DomainStreamChunk } from '@/server/shared/domain/types/stream-chunk.type';
import { MessageEntity } from '../entities/message.entity';
import { ParsedUserPrompt } from '../types/parsed-user-prompt.type';
import type { AppStreamToolApprovalRequest, SubagentStreamEvent } from '../types/stream-events';
import type { WorkspaceContext } from '../types/workspace-context.type';

export abstract class AiContract {
  abstract generateStream(data: {
    agent: AgentEntity;
    userSettings: UserSettingsEntity;
    parsedPrompt: ParsedUserPrompt[];
    history: MessageEntity[];
    model: ModelEntity;
    context?: WorkspaceContext;
    taskId: string;
  }): AsyncGenerator<DomainStreamChunk | SubagentStreamEvent | AppStreamToolApprovalRequest, string, unknown>;
}
