import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { ImprovementPolicyMode } from '@/server/shared/enums/improvements/improvement-policy-mode.enum';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyImprovementTargetContract, AgentImprovementTargetContract, SkillFileImprovementTargetContract } from '../contracts/improvement-targets.contract';
import { ImprovementRepository } from '../repositories/improvement.repository';
import { ImprovementApplicationService } from '../services/improvement-application.service';

export type CreateImprovementProposalInput = {
  scopeType: MemoryScopeType;
  scopeId?: UUID | null;
  targetType: ImprovementTargetType;
  targetId?: UUID | null;
  targetField?: string | null;
  title: string;
  rationale: string;
  proposedChange: Record<string, unknown>;
  signalId?: string | null;
  metadata?: Record<string, unknown> | null;
};

@Injectable()
export class CreateImprovementProposalUseCase {
  private readonly logger = new Logger(CreateImprovementProposalUseCase.name);

  constructor(
    private readonly repository: ImprovementRepository,
    private readonly applicationService: ImprovementApplicationService,
    private readonly agentTargets: AgentImprovementTargetContract,
    private readonly agencyTargets: AgencyImprovementTargetContract,
    private readonly skillFileTargets: SkillFileImprovementTargetContract,
    @Optional() private readonly createNotificationUseCase?: CreateNotificationUseCase,
  ) {}

  async execute(input: CreateImprovementProposalInput) {
    if (input.targetType === 'memory') {
      throw new BadRequestException('Memory changes must be handled by Memory Manager, not Improvement Manager');
    }
    const policy = await this.repository.resolvePolicy({
      scopeType: input.scopeType,
      scopeId: input.scopeId ?? null,
      targetType: this.policyTargetType(input.targetType),
    });
    const proposedChange = await this.withPreviousSnapshot(input);
    const proposal = await this.repository.createProposal({
      ...input,
      proposedChange,
      scopeId: input.scopeId ?? null,
      status: ImprovementProposalStatus.PENDING_REVIEW,
    });

    if (proposal.status === ImprovementProposalStatus.PENDING_REVIEW && this.createNotificationUseCase) {
      void this.createNotificationUseCase.execute({
        type: NotificationType.IMPROVEMENT_PROPOSAL,
        title: `Nova proposta de melhoria: ${proposal.title}`,
        metadata: { proposalId: proposal.id, targetType: input.targetType },
      });
    }

    if (policy.mode === ImprovementPolicyMode.AUTO) {
      try {
        return await this.applicationService.apply(proposal, 'auto');
      } catch (error) {
        this.logger.error(
          `Auto-apply failed for proposal ${proposal.id}: ${error instanceof Error ? error.message : String(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
        // If auto-apply fails, we return the proposal in PENDING_REVIEW state
        // so the user can review and manually apply it (and see the error).
        return proposal;
      }
    }

    return proposal;
  }

  private async withPreviousSnapshot(input: CreateImprovementProposalInput): Promise<Record<string, unknown>> {
    const change = { ...input.proposedChange };

    if (input.targetType === ImprovementTargetType.AGENT_PROMPT && input.targetId && change.previousSystemPrompt === undefined) {
      const agent = await this.agentTargets.queryById(input.targetId);
      change.previousSystemPrompt = agent.systemPrompt ?? '';
    }

    if (input.targetType === ImprovementTargetType.SKILL_FILE && input.targetId && change.previousContent === undefined) {
      const file = await this.skillFileTargets.findById(input.targetId);
      change.previousContent = file?.content ?? '';
    }

    if (input.targetType === ImprovementTargetType.AGENCY && input.targetId && change.previousAgency === undefined) {
      change.previousAgency = await this.agencyTargets.queryById(input.targetId);
    }

    return change;
  }

  private policyTargetType(targetType: ImprovementTargetType): ImprovementTargetType {
    return targetType === ImprovementTargetType.SKILL_FILE ? ImprovementTargetType.SKILL : targetType;
  }
}
