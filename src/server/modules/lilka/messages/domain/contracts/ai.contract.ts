import type { ModelMessage, TextStreamPart, ToolSet } from 'ai';
import { AgentEntity } from '@/server/modules/lilka/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/modules/lilka/models/domain/entities/model.entity';
import { GenerationSettings } from '../../outbound/types/ai-settings.type';
import type { SubagentStreamEvent } from '../../outbound/types/subagent.type';
import type { AppStreamToolApprovalRequest } from '../types/stream-events';
import type { WorkspaceContext } from '../../inbound/dtos/stream.dtos';

export abstract class AiContract {
  abstract generateStream(data: {
    agent: AgentEntity;
    settings: GenerationSettings;
    message: ModelMessage[];
    model: ModelEntity;
    context?: WorkspaceContext;
    taskId: string;
  }): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest, string, unknown>;
}
