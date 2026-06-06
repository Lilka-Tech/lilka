import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { MemoryRepository } from '@/server/lilka/memories/domain/repositories/memory.repository';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { SkillFileRepository } from '@/server/lilka/skills/domain/repositories/skill-file.repository';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import {
  type EvaluatorAgent,
  EvaluatorContextContract,
  type EvaluatorMemory,
  type EvaluatorMessage,
  type EvaluatorSkillFile,
} from '../../domain/contracts/evaluator-context.contract';

@Injectable()
export class EvaluatorContextAdapter implements EvaluatorContextContract {
  constructor(
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
    private readonly agentRepository: AgentRepository,
    private readonly skillFileRepository: SkillFileRepository,
    private readonly memoryRepository: MemoryRepository,
  ) {}

  async queryConversationHistory(conversationId: UUID): Promise<EvaluatorMessage[]> {
    const messages = await this.messageRepo.find({
      where: { conversationId },
      order: { createdAt: 'ASC' },
      take: 50,
    });
    return messages.map((m) => ({
      role: m.role,
      content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
      createdAt: m.createdAt,
    }));
  }

  async queryAgentDetails(agentId: UUID): Promise<EvaluatorAgent | null> {
    try {
      const agent = await this.agentRepository.findAgentById(agentId);
      return { id: agent.id, name: agent.name, systemPrompt: agent.systemPrompt ?? '', temperature: agent.temperature, reasoningEffort: agent.reasoningEffort };
    } catch {
      return null;
    }
  }

  async querySkillFiles(skillId: UUID): Promise<EvaluatorSkillFile[]> {
    const files = await this.skillFileRepository.findBySkillId(skillId);
    return files.map((f) => ({ id: f.id, skillId: skillId as string, path: f.path, content: f.content }));
  }

  async queryMemories(scopeType: string, scopeId: UUID | null): Promise<EvaluatorMemory[]> {
    const memories = await this.memoryRepository.queryMemories({
      scopeType: scopeType as MemoryScopeType,
      scopeId,
      active: true,
      take: 20,
    });
    return memories.map((m) => ({ id: m.id, title: m.title, content: m.content, tags: m.tags, active: m.active }));
  }
}
