import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { InstructionBlock } from '../services/instruction-context';
import type { SystemOnePendingInput, SystemOneResumeState } from '../types/system-one-resume.types';

export type SystemOneChatInput = {
  agent: AgentEntity;
  decisionGraph?: DecisionGraphV1;
  model: ModelEntity;
  userSettings: UserSettingsEntity;
  userPrompt: string;
  systemPrompt?: string;
  instructionBlocks?: InstructionBlock[];
  userMessages?: string[];
  projectId?: UUID | null;
  conversationId: UUID;
  generationRunId: UUID;
  workspaceRoot?: string;
  signal?: AbortSignal;
  onProviderRequest?: () => Promise<void> | void;
  onInputRequest?: (pending: SystemOnePendingInput) => Promise<{ version: number }>;
  awaitInput?: (pending: SystemOnePendingInput) => Promise<Record<string, unknown>>;
  resume?: SystemOneResumeState;
  onToolLifecycle?: (event: ToolLifecycleEvent) => Promise<void> | void;
};

export abstract class SystemOneChatPort {
  abstract run(input: SystemOneChatInput): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>;
}
