import type { Result } from '@/server/shared/types/result-helper.type';

export abstract class ConversationResumeContract {
  abstract start(input: {
    conversationId: string;
    agentId: string;
    userPrompt: string;
    lifecycleTrigger?: 'manual' | 'schedule' | 'goal';
  }): Promise<Result<{ runId: string }>>;

  abstract queryActive(conversationId: string): Promise<{ runId: string; status: 'pending' | 'running' | 'waiting_input' } | null>;
}
