import type { UUID } from '@/server/shared/types/uuid';

export type ImprovementAgentTarget = {
  id: UUID;
  systemPrompt?: string | null;
};

export abstract class AgentImprovementTargetContract {
  abstract queryById(id: UUID): Promise<ImprovementAgentTarget>;
  abstract updateSystemPrompt(id: UUID, systemPrompt: string): Promise<ImprovementAgentTarget>;
}

export type ImprovementSkillTargetFile = {
  id?: UUID;
  path: string;
  content: string;
};

export type ImprovementSkillTarget = {
  id: UUID;
  name: string;
  description: string;
  files: ImprovementSkillTargetFile[];
};

export abstract class SkillImprovementTargetContract {
  abstract create(data: { name: string; description: string; files: Array<{ path: string; content: string }> }): Promise<ImprovementSkillTarget>;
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

export type ImprovementAgencyTargetStep = {
  id?: UUID;
  key?: string;
  name: string;
  description?: string | null;
  order: number;
  agentId?: UUID | null;
  subAgencyId?: UUID | null;
  parentId?: UUID | null;
  parentKey?: string | null;
  isQualityGate?: boolean;
  returnToStepId?: UUID | null;
  returnToStepKey?: string | null;
  maxRetries?: number | null;
  numberOfReexecutions?: number | null;
};

export type ImprovementAgencyTarget = {
  id: UUID;
  name: string;
  description: string;
  outputPath?: string | null;
  outputFormat?: string | null;
  parentAgencyId?: UUID | null;
  steps: ImprovementAgencyTargetStep[];
};

export abstract class AgencyImprovementTargetContract {
  abstract queryById(id: UUID): Promise<ImprovementAgencyTarget>;
  abstract updateFlow(
    id: UUID,
    data: {
      name?: string;
      description?: string;
      outputPath?: string | null;
      outputFormat?: string | null;
      steps: ImprovementAgencyTargetStep[];
    },
  ): Promise<ImprovementAgencyTarget>;
}
