import type { ContextSnapshot } from '../services/context-hooks';

export interface CapturedConversationContextPlan {
  readonly revision: number;
  readonly instructions: string | null;
  readonly turnContext: string | null;
  readonly context: ContextSnapshot | null;
  readonly hasKnowledge?: boolean;
}

export abstract class ConversationContextHookContract {
  abstract capture(input: {
    projectId?: string | null;
    agentId: string;
    conversationId?: string;
    taskId?: string;
    generationRunId?: string;
    cwd?: string;
    prompt: string;
    signal?: AbortSignal;
  }): Promise<CapturedConversationContextPlan>;
}
