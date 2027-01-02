import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ExplorationDomain, ExplorationHints } from '@/server/shared/types/decision-exploration';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

export type DecisionExplorationStreamInput = {
  readonly agent: AgentEntity;
  readonly model?: ModelEntity | null;
  readonly objective: string;
  readonly workspaceRoot?: string | null;
  readonly projectId?: string | null;
  readonly domains?: readonly ExplorationDomain[];
  readonly permittedMcpNames?: readonly string[];
  readonly hints?: ExplorationHints;
  readonly beamWidth?: number;
  readonly maxSteps?: number;
  readonly abortSignal?: AbortSignal;
  readonly onProviderRequest?: () => void | Promise<void>;
};

/**
 * Pure System 1 decision-exploration stream port.
 * Completely isolated from the generative System 2 engine (`AiContract`).
 */
export abstract class DecisionExplorationStreamPort {
  abstract generateStream(input: DecisionExplorationStreamInput): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>;
}
