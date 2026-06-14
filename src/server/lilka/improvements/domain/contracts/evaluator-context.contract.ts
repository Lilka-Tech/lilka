import type { UUID } from '@/server/shared/types/uuid';

export type EvaluatorMessage = { role: string; content: string; createdAt: Date };
export type EvaluatorAgent = {
  id: UUID;
  name: string;
  description?: string | null;
  type?: string | null;
  systemPrompt: string;
  temperature?: number | null;
  reasoningEffort?: number | null;
};
export type EvaluatorAgentSummary = {
  id: UUID;
  name: string;
  description?: string | null;
  type?: string | null;
  skillIds: string[];
  systemPromptPreview: string;
};
export type EvaluatorSkillFile = { id: UUID; skillId: string; path: string; content: string };
export type EvaluatorSkillSummary = { id: string; name: string; description?: string | null; fileCount: number; filePaths: string[] };
export type EvaluatorAgencyStep = {
  id: UUID;
  agencyId: UUID;
  name: string;
  description?: string | null;
  order: number;
  agentId?: UUID | null;
  agentName?: string | null;
  subAgencyId?: UUID | null;
  subAgencyName?: string | null;
  parentId?: UUID | null;
  isQualityGate: boolean;
  returnToStepId?: UUID | null;
  returnToStepName?: string | null;
  maxRetries?: number | null;
  numberOfReexecutions?: number | null;
};
export type EvaluatorAgency = {
  id: UUID;
  name: string;
  description: string;
  outputPath?: string | null;
  outputFormat?: string | null;
  parentAgencyId?: UUID | null;
  steps: EvaluatorAgencyStep[];
};
export type EvaluatorAgencySummary = {
  id: UUID;
  name: string;
  description?: string | null;
  stepCount: number;
  qualityGateCount: number;
  stepNames: string[];
};
export type EvaluatorMemory = { id: UUID; title: string; content: string; tags?: string[] | null; active: boolean };

export abstract class EvaluatorContextContract {
  abstract queryConversationHistory(conversationId: UUID): Promise<EvaluatorMessage[]>;
  abstract queryAgentDetails(agentId: UUID): Promise<EvaluatorAgent | null>;
  abstract queryAgents(): Promise<EvaluatorAgentSummary[]>;
  abstract querySkillFiles(skillId: UUID): Promise<EvaluatorSkillFile[]>;
  abstract querySkills(): Promise<EvaluatorSkillSummary[]>;
  abstract queryAgencyDetails(agencyId: UUID): Promise<EvaluatorAgency | null>;
  abstract queryAgencies(): Promise<EvaluatorAgencySummary[]>;
  abstract queryMemories(scopeType: string, scopeId: UUID | null): Promise<EvaluatorMemory[]>;
}
