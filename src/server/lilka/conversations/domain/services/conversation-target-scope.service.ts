import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { assertAgentProjectScope } from '@/server/lilka/agents/domain/agent-project-scope';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '../entities/conversation.entity';

@Injectable()
export class ConversationTargetScopeService {
  constructor(
    @InjectRepository(AgentEntity) private readonly agents: Repository<AgentEntity>,
    @InjectRepository(AgencyEntity) private readonly agencies: Repository<AgencyEntity>,
    @InjectRepository(ConversationEntity) private readonly conversations: Repository<ConversationEntity>,
  ) {}

  async assertTarget(input: { kind?: string; targetId?: string | null; projectId?: string | null }): Promise<void> {
    if (!input.targetId) return;
    if (input.kind === 'agency') {
      const agency = await this.agencies.findOne({ where: { id: input.targetId as never }, select: { id: true, projectId: true } });
      if (!agency) throw new NotFoundException('Line não encontrada.');
      if (agency.projectId && agency.projectId !== input.projectId) throw new BadRequestException('A line pertence a outro projeto.');
      return;
    }
    const agent = await this.agents.findOne({ where: { id: input.targetId as never }, select: { id: true, scopeType: true, scopeProjectId: true } });
    if (!agent) throw new NotFoundException('Agente não encontrado.');
    assertAgentProjectScope(agent, input.projectId);
  }

  /** Draft prewarming prepares a backend connection but never authorizes a prompt. */
  async assertAgentPrewarm(input: { agentId: string; conversationId: string; projectId?: string | null }): Promise<void> {
    const conversation = await this.conversations.findOne({ where: { id: input.conversationId as never }, select: { id: true, projectId: true } });
    const normalizedProjectId = input.projectId ?? null;
    if (conversation && input.projectId !== undefined && normalizedProjectId !== (conversation.projectId ?? null)) {
      throw new BadRequestException('A conversa pertence a outro projeto.');
    }
    await this.assertTarget({ kind: 'agent', targetId: input.agentId, projectId: conversation ? conversation.projectId : normalizedProjectId });
  }

  async assertAgentExecution(input: { agentId: string; conversationId: string; projectId?: string | null }): Promise<void> {
    const conversation = await this.conversations.findOne({ where: { id: input.conversationId as never }, select: { id: true, projectId: true } });
    if (!conversation) throw new NotFoundException('Conversa não encontrada.');
    if (input.projectId !== undefined && (input.projectId ?? null) !== (conversation.projectId ?? null)) {
      throw new BadRequestException('A conversa pertence a outro projeto.');
    }
    await this.assertTarget({ kind: 'agent', targetId: input.agentId, projectId: conversation.projectId });
  }
}
