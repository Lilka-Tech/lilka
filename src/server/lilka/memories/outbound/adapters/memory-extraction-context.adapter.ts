import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { MessageContentPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import {
  type MemoryExtractionAgent,
  MemoryExtractionContextContract,
  type MemoryExtractionConversation,
  type MemoryExtractionMemory,
  type MemoryExtractionMessage,
  type MemoryExtractionProfile,
} from '../../domain/contracts/memory-extraction-context.contract';
import { MemoryRepository } from '../../domain/repositories/memory.repository';

@Injectable()
export class MemoryExtractionContextAdapter implements MemoryExtractionContextContract {
  constructor(
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
    private readonly agentRepository: AgentRepository,
    private readonly agencyRepository: AgencyRepository,
    private readonly memoryRepository: MemoryRepository,
  ) {}

  async queryConversation(conversationId: UUID): Promise<MemoryExtractionConversation | null> {
    const conversation = await this.conversationRepo.findOne({ where: { id: conversationId } });
    if (!conversation) return null;
    return {
      id: conversation.id,
      title: conversation.title,
      kind: conversation.kind,
      surface: conversation.surface,
      targetId: conversation.targetId ?? null,
      targetName: conversation.targetName ?? null,
      projectId: conversation.projectId ?? null,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
    };
  }

  async queryConversationHistory(conversationId: UUID): Promise<MemoryExtractionMessage[]> {
    const messages = await this.messageRepo.find({
      where: { conversationId },
      order: { createdAt: 'DESC' },
      take: 80,
    });
    return messages.reverse().map((message) => ({
      role: message.role,
      content: this.contentToText(message.content),
      actorUserId: message.actorUserId ?? null,
      createdAt: message.createdAt,
    }));
  }

  async queryAgentDetails(agentId: UUID): Promise<MemoryExtractionAgent | null> {
    try {
      const agent = await this.agentRepository.findAgentById(agentId);
      return {
        id: agent.id,
        name: agent.name,
        description: agent.description,
        systemPrompt: agent.systemPrompt ?? '',
      };
    } catch {
      return null;
    }
  }

  async queryMemories(input: {
    scopeType: MemoryScopeType;
    scopeId?: UUID | null;
    search?: string;
    active?: boolean;
    take?: number;
  }): Promise<MemoryExtractionMemory[]> {
    const memories = await this.memoryRepository.queryMemories(input);
    return memories.map((memory) => ({
      id: memory.id,
      scopeType: memory.scopeType,
      scopeId: memory.scopeId ?? null,
      title: memory.title,
      content: memory.content,
      tags: memory.tags ?? null,
      active: memory.active,
    }));
  }

  async queryProfiles(input?: { scopeType?: MemoryScopeType; scopeId?: UUID | null }): Promise<MemoryExtractionProfile[]> {
    const profiles = await this.memoryRepository.queryProfiles(input);
    return profiles.map((profile) => ({
      id: profile.id,
      scopeType: profile.scopeType,
      scopeId: profile.scopeId ?? null,
      content: profile.content,
      active: profile.active,
      version: profile.version,
    }));
  }

  async queryAgencyAgents(agencyId: UUID): Promise<UUID[]> {
    try {
      const agency = await this.agencyRepository.findById(agencyId);
      const agentIds = new Set<UUID>();
      for (const step of agency.steps ?? []) {
        if (step.agentId) {
          agentIds.add(step.agentId);
        }
      }
      return Array.from(agentIds);
    } catch {
      return [];
    }
  }

  private contentToText(content: string | MessageContentPart[]): string {
    if (typeof content === 'string') return content;
    return content
      .map((part) => {
        if (part.type === 'text') return part.text;
        if (part.type === 'file') return part.textPreview ?? part.name ?? part.path ?? part.url;
        return JSON.stringify(part);
      })
      .filter(Boolean)
      .join('\n');
  }
}
