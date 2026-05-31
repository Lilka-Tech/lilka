import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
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

export type ImprovementMemoryTarget = {
  id: UUID;
  scopeType: string;
  scopeId?: UUID | null;
  memoryStrategyId?: UUID | null;
  title: string;
  content: string;
  tags?: string[] | null;
  metadata?: Record<string, unknown> | null;
  active?: boolean;
  source?: string | null;
};

export type CreateImprovementMemoryInput = {
  scopeType: MemoryScopeType;
  scopeId: UUID | null;
  title: string;
  content: string;
  memoryStrategyId: UUID | null;
  tags: string[] | null;
  metadata: Record<string, unknown> | null | undefined;
  source: string;
};

export type UpdateImprovementMemoryInput = {
  id: UUID;
  title?: string;
  content?: string;
  tags?: string[];
  metadata?: Record<string, unknown> | null;
};

export abstract class MemoryImprovementTargetContract {
  abstract findById(id: UUID): Promise<ImprovementMemoryTarget | null>;
  abstract create(input: CreateImprovementMemoryInput): Promise<ImprovementMemoryTarget>;
  abstract update(input: UpdateImprovementMemoryInput): Promise<ImprovementMemoryTarget>;
}
