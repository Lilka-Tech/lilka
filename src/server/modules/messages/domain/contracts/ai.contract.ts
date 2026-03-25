import type { ModelMessage, TextStreamPart, ToolSet } from 'ai';
import { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/modules/models/domain/entities/model.entity';
import { GenerationSettings } from '../../outbound/types/ai-settings.type';
import type { SubagentStreamEvent } from '../../outbound/types/subagent.type';

export abstract class AiContract {
  abstract generateStream(data: {
    agent: AgentEntity;
    settings: GenerationSettings;
    message: ModelMessage[];
    model: ModelEntity;
  }): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string, unknown>;
}
