import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ResolvedGuideContext } from '@/server/lilka/guides/domain/guide.types';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { AdvisorGenerationResult, AdvisorStreamEvent } from '@/server/shared/types/message-generation.type';
import type { SubagentExecutionContext } from './subagent-executor.contract';

export type AdvisorReference = { id?: string; name?: string };

export type ConsultAdvisorParams = {
  /** The agent invoking the advisor tool. Used for the self-consult and same-project scope guards. */
  callerAgent: AgentEntity;
  /** Which advisor to consult, by id (preferred) or name. */
  advisorRef: AdvisorReference;
  /** The full, self-contained question for the advisor. */
  question: string;
  /** Optional extra background appended to the question. */
  context?: string;
  /** Current depth in the advisor/subagent call chain. Root callers pass 1. */
  depth: number;
  userSettings: UserSettingsEntity;
  /** Effective project guide context inherited when no advisor-specific resolution is available. */
  guideContext?: ResolvedGuideContext;
  abortSignal?: AbortSignal;
  /** Inherited project/conversation context so the advisor can access project files. */
  executionContext?: SubagentExecutionContext;
};

export abstract class AdvisorExecutorContract {
  /**
   * Consult a configured advisor agent for a single, synchronous answer. The advisor runs
   * a bounded turn using its own cognitive configuration and granted tools, inheriting
   * only the caller's execution scope and ancestor restrictions. Streams intermediate events and resolves to the final text.
   */
  abstract consultAdvisorStream(params: ConsultAdvisorParams): AsyncGenerator<AdvisorStreamEvent, AdvisorGenerationResult, unknown>;
}
