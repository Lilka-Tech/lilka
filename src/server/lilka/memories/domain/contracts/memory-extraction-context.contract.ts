import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';

export type MemoryExtractionConversation = {
  id: UUID;
  title: string;
  kind: string;
  surface: string;
  targetId?: UUID | null;
  targetName?: string | null;
  projectId?: UUID | null;
  createdAt: Date;
  updatedAt: Date;
};

export type MemoryExtractionMessage = {
  role: string;
  content: string;
  actorUserId?: UUID | null;
  createdAt: Date;
};

export type MemoryExtractionAgent = {
  id: UUID;
  name: string;
  description: string;
  systemPrompt: string;
};

export type MemoryExtractionMemory = {
  id: UUID;
  scopeType: MemoryScopeType;
  scopeId?: UUID | null;
  title: string;
  content: string;
  tags?: string[] | null;
  active: boolean;
};

export type MemoryExtractionProfile = {
  id: UUID;
  scopeType: MemoryScopeType;
  scopeId?: UUID | null;
  content: string;
  active: boolean;
  version: number;
};

export abstract class MemoryExtractionContextContract {
  abstract queryConversation(conversationId: UUID): Promise<MemoryExtractionConversation | null>;
  abstract queryConversationHistory(conversationId: UUID): Promise<MemoryExtractionMessage[]>;
  abstract queryAgentDetails(agentId: UUID): Promise<MemoryExtractionAgent | null>;
  abstract queryMemories(input: {
    scopeType: MemoryScopeType;
    scopeId?: UUID | null;
    search?: string;
    active?: boolean;
    take?: number;
  }): Promise<MemoryExtractionMemory[]>;
  abstract queryProfiles(input?: { scopeType?: MemoryScopeType; scopeId?: UUID | null }): Promise<MemoryExtractionProfile[]>;
  abstract queryAgencyAgents(agencyId: UUID): Promise<UUID[]>;
}
