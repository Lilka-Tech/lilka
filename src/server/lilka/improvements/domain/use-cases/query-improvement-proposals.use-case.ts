import { Injectable } from '@nestjs/common';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { AgentImprovementTargetContract, SkillFileImprovementTargetContract } from '../contracts/improvement-targets.contract';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class QueryImprovementProposalsUseCase {
  constructor(
    private readonly repository: ImprovementRepository,
    private readonly agentTargets: AgentImprovementTargetContract,
    private readonly skillFileTargets: SkillFileImprovementTargetContract,
  ) {}

  async execute(input?: Parameters<ImprovementRepository['queryProposals']>[0]) {
    const proposals = await this.repository.queryProposals(input);
    const filtered = proposals.filter((proposal) => proposal.targetType !== ImprovementTargetType.MEMORY);
    return Promise.all(filtered.map((proposal) => this.enrichPreviousSnapshot(proposal)));
  }

  private async enrichPreviousSnapshot(proposal: ImprovementProposalEntity): Promise<ImprovementProposalEntity> {
    if (proposal.targetType === ImprovementTargetType.SKILL) return proposal;
    if (this.hasStoredPreviousSnapshot(proposal)) return proposal;

    const previous = await this.resolvePreviousContent(proposal);
    if (previous === null) return proposal;

    const proposedChange = { ...proposal.proposedChange };
    if (proposal.targetType === ImprovementTargetType.AGENT_PROMPT) {
      proposedChange.previousSystemPrompt = previous;
    } else if (proposal.targetType === ImprovementTargetType.SKILL_FILE) {
      proposedChange.previousContent = previous;
    }

    return { ...proposal, proposedChange };
  }

  private hasStoredPreviousSnapshot(proposal: ImprovementProposalEntity): boolean {
    const change = proposal.proposedChange ?? {};
    if (proposal.targetType === ImprovementTargetType.AGENT_PROMPT) return typeof change.previousSystemPrompt === 'string';
    if (proposal.targetType === ImprovementTargetType.SKILL_FILE) return typeof change.previousContent === 'string';
    return false;
  }

  private async resolvePreviousContent(proposal: ImprovementProposalEntity): Promise<string | null> {
    if (proposal.status === ImprovementProposalStatus.APPLIED) {
      const revisions = await this.repository.queryRevisions({ proposalId: proposal.id, take: 1 });
      const snapshot = revisions[0]?.beforeSnapshot;
      if (!snapshot) return null;
      if (proposal.targetType === ImprovementTargetType.AGENT_PROMPT) {
        return typeof snapshot.systemPrompt === 'string' ? snapshot.systemPrompt : snapshot.systemPrompt == null ? '' : null;
      }
      if (proposal.targetType === ImprovementTargetType.SKILL_FILE) {
        return typeof snapshot.content === 'string' ? snapshot.content : snapshot.content == null ? '' : null;
      }
    }

    if (!proposal.targetId) return null;

    if (proposal.targetType === ImprovementTargetType.AGENT_PROMPT) {
      const agent = await this.agentTargets.queryById(proposal.targetId);
      return agent.systemPrompt ?? '';
    }

    if (proposal.targetType === ImprovementTargetType.SKILL_FILE) {
      const file = await this.skillFileTargets.findById(proposal.targetId);
      return file?.content ?? '';
    }

    return null;
  }
}
