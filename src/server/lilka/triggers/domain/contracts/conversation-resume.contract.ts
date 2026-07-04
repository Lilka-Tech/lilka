import type { Result } from '@/server/shared/types/result-helper.type';

export abstract class ConversationResumeContract {
  abstract start(input: { conversationId: string; agentId: string; userPrompt: string }): Promise<Result<{ runId: string }>>;
}
