import type { UUID } from '@/server/shared/types/uuid';

export type EvaluatorMessage = { role: string; content: string; createdAt: Date };
export type EvaluatorAgent = { id: UUID; name: string; systemPrompt: string; temperature?: number | null; reasoningEffort?: number | null };
export type EvaluatorSkillFile = { id: UUID; skillId: string; path: string; content: string };
export type EvaluatorMemory = { id: UUID; title: string; content: string; tags?: string[] | null; active: boolean };

export abstract class EvaluatorContextContract {
  abstract queryConversationHistory(conversationId: UUID): Promise<EvaluatorMessage[]>;
  abstract queryAgentDetails(agentId: UUID): Promise<EvaluatorAgent | null>;
  abstract querySkillFiles(skillId: UUID): Promise<EvaluatorSkillFile[]>;
  abstract queryMemories(scopeType: string, scopeId: UUID | null): Promise<EvaluatorMemory[]>;
}
