import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { HistoryTriggerContract } from '@/server/lilka/memories/domain/contracts/history-trigger.contract';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { TriggerEntity } from '../entities/trigger.entity';
import type { TriggerCreateData, TriggerUpdateData } from '../repositories/trigger.repository';

type TriggerTargets = Pick<TriggerCreateData, 'agencyId' | 'agentId' | 'conversationId' | 'sourceAgencyId'>;

@Injectable()
export class TriggerScopePolicyService {
  constructor(
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @InjectRepository(AgencyEntity) private readonly agencies: Repository<AgencyEntity>,
    @InjectRepository(AgentEntity) private readonly agents: Repository<AgentEntity>,
    @InjectRepository(ConversationEntity) private readonly conversations: Repository<ConversationEntity>,
    @Optional() private readonly modules?: ModuleRef,
  ) {}

  async assertTargets(projectId: string, targets: Partial<TriggerTargets>): Promise<void> {
    const project = await this.projects.findOne({ where: { id: projectId } });
    if (!project) throw new NotFoundException('TRIGGER_PROJECT_NOT_FOUND');

    for (const id of [targets.agencyId, targets.sourceAgencyId].filter(Boolean) as string[]) {
      const agency = await this.agencies.findOne({ where: { id: id as never } });
      if (!agency || agency.projectId !== projectId || !(project.linkedAgencyIds ?? []).includes(id)) {
        throw new BadRequestException('TRIGGER_TARGET_OUT_OF_SCOPE');
      }
    }
    if (targets.agentId) {
      const agent = await this.agents.findOne({ where: { id: targets.agentId as never } });
      if (!agent || agent.scopeProjectId !== projectId || !(project.linkedAgentIds ?? []).includes(targets.agentId)) {
        throw new BadRequestException('TRIGGER_TARGET_OUT_OF_SCOPE');
      }
    }
    if (targets.conversationId) {
      const conversation = await this.conversations.findOne({ where: { id: targets.conversationId as never } });
      if (!conversation || conversation.projectId !== projectId) throw new BadRequestException('TRIGGER_CONVERSATION_OUT_OF_SCOPE');
    }
  }

  async assertRunnable(trigger: TriggerEntity): Promise<void> {
    if (trigger.historySettingId) {
      if (!this.modules) throw new BadRequestException('History trigger runtime unavailable');
      await this.modules.get(HistoryTriggerContract, { strict: false }).assertRunnable(trigger);
      return;
    }
    if (!trigger.projectId) throw new BadRequestException('TRIGGER_PROJECT_REQUIRED');
    if (trigger.targetKind === 'eval') {
      const project = await this.projects.findOne({ where: { id: trigger.projectId } });
      if (!project) throw new NotFoundException('TRIGGER_PROJECT_NOT_FOUND');
      return;
    }
    await this.assertTargets(trigger.projectId, {
      agencyId: trigger.agencyId ?? undefined,
      agentId: trigger.agentId ?? undefined,
      conversationId: trigger.conversationId ?? undefined,
      sourceAgencyId: trigger.sourceAgencyId ?? undefined,
    });
  }

  targetPatch(data: TriggerUpdateData): Partial<TriggerTargets> {
    return {
      agencyId: data.agencyId ?? undefined,
      agentId: data.agentId ?? undefined,
      conversationId: data.conversationId ?? undefined,
      sourceAgencyId: data.sourceAgencyId ?? undefined,
    };
  }
}
