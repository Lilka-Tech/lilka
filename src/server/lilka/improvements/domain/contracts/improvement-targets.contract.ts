import type { UUID } from '@/server/shared/types/uuid';

export type ImprovementAgentTarget = {
  id: UUID;
  systemPrompt?: string | null;
};

export abstract class AgentImprovementTargetContract {
  abstract queryById(id: UUID): Promise<ImprovementAgentTarget>;
  abstract updateSystemPrompt(id: UUID, systemPrompt: string): Promise<ImprovementAgentTarget>;
}

export type ImprovementSkillFileTarget = {
  id: UUID;
  path: string;
  content: string;
};

export abstract class SkillFileImprovementTargetContract {
  abstract findById(id: UUID): Promise<ImprovementSkillFileTarget | null>;
  abstract updateContent(id: UUID, content: string): Promise<ImprovementSkillFileTarget | null>;
}
