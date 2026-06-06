import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentImprovementTargetContract, SkillFileImprovementTargetContract } from '../contracts/improvement-targets.contract';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class ImprovementApplicationService {
  constructor(
    private readonly repository: ImprovementRepository,
    private readonly agentTargets: AgentImprovementTargetContract,
    private readonly skillFileTargets: SkillFileImprovementTargetContract,
  ) {}

  async apply(proposal: ImprovementProposalEntity, appliedBy: 'auto' | 'user') {
    if (proposal.status === ImprovementProposalStatus.APPLIED) return proposal;

    const beforeSnapshot = await this.snapshotBefore(proposal);
    const afterSnapshot = await this.applyTarget(proposal);

    await this.repository.createRevision({
      proposalId: proposal.id,
      targetType: proposal.targetType,
      targetId: this.resolveRevisionTargetId(proposal, afterSnapshot),
      beforeSnapshot,
      afterSnapshot,
      appliedBy,
      source: proposal.signalId ? `signal:${proposal.signalId}` : 'proposal',
    });

    const updated = await this.repository.updateProposalStatus(proposal.id, ImprovementProposalStatus.APPLIED);
    if (!updated) throw new NotFoundException(`Improvement proposal not found: ${proposal.id}`);
    return updated;
  }

  private async snapshotBefore(proposal: ImprovementProposalEntity): Promise<Record<string, unknown> | null> {
    if (proposal.targetType === ImprovementTargetType.AGENT_PROMPT) {
      if (!proposal.targetId) return null;
      const agent = await this.agentTargets.queryById(proposal.targetId);
      return { id: agent.id, systemPrompt: agent.systemPrompt ?? null };
    }
    if (proposal.targetType === ImprovementTargetType.SKILL_FILE) {
      if (!proposal.targetId) return null;
      const file = await this.skillFileTargets.findById(proposal.targetId);
      return file ? { id: file.id, path: file.path, content: file.content } : null;
    }
    return null;
  }

  private async applyTarget(proposal: ImprovementProposalEntity): Promise<ImprovementSnapshot> {
    const change = proposal.proposedChange;
    if (proposal.targetType === ImprovementTargetType.AGENT_PROMPT) {
      const systemPrompt = this.requiredString(change.systemPrompt, 'systemPrompt');
      if (!proposal.targetId) throw new BadRequestException('agent_prompt proposal requires targetId');
      const agent = await this.agentTargets.updateSystemPrompt(proposal.targetId, systemPrompt);
      return { id: agent.id, systemPrompt: agent.systemPrompt };
    }

    if (proposal.targetType === ImprovementTargetType.SKILL_FILE) {
      const content = this.requiredString(change.content, 'content');
      if (!proposal.targetId) throw new BadRequestException('skill_file proposal requires targetId');
      const file = await this.skillFileTargets.updateContent(proposal.targetId, content);
      if (!file) throw new NotFoundException(`Skill file not found: ${proposal.targetId}`);
      return { id: file.id, path: file.path, content: file.content };
    }

    throw new BadRequestException(`Unsupported improvement target: ${proposal.targetType}`);
  }

  private resolveRevisionTargetId(proposal: ImprovementProposalEntity, afterSnapshot: ImprovementSnapshot): UUID | null {
    return proposal.targetId ?? (typeof afterSnapshot.id === 'string' ? afterSnapshot.id : null);
  }

  private requiredString(value: unknown, field: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) throw new BadRequestException(`proposedChange.${field} is required`);
    return value;
  }
}

type ImprovementSnapshot = {
  id: UUID;
  systemPrompt?: string | null;
  path?: string;
  content?: string;
};
