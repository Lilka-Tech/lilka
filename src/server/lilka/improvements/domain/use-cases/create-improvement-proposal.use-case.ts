import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { GetNotificationPreferencesUseCase } from '@/server/lilka/notifications/domain/use-cases/get-notification-preferences.use-case';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { type ImprovementProposalCreateData, ImprovementProposalRepository } from '../repositories/improvement-proposal.repository';
import { ImprovementApprovalPolicyService } from '../services/improvement-approval-policy.service';
import { ImprovementProjectScopeService } from '../services/improvement-project-scope.service';
import { MemoryEngineProposalAuthorityService } from '../services/memory-engine-proposal-authority.service';
import { ApplyImprovementProposalUseCase } from './apply-improvement-proposal.use-case';

@Injectable()
export class CreateImprovementProposalUseCase {
  constructor(
    private readonly repository: ImprovementProposalRepository,
    @Optional() private readonly createNotificationUseCase?: CreateNotificationUseCase,
    @Optional() private readonly getNotificationPreferencesUseCase?: GetNotificationPreferencesUseCase,
    @Optional() private readonly applyImprovementProposalUseCase?: ApplyImprovementProposalUseCase,
    @Optional() private readonly approvalPolicy?: ImprovementApprovalPolicyService,
    @InjectPinoLogger(CreateImprovementProposalUseCase.name)
    @Optional()
    private readonly logger?: PinoLogger,
    @Optional() private readonly projectScope?: ImprovementProjectScopeService,
    @Optional() private readonly engineAuthority?: MemoryEngineProposalAuthorityService,
  ) {}

  async execute(data: ImprovementProposalCreateData): Promise<ImprovementProposalEntity> {
    if (data.projectId && !this.projectScope) throw new BadRequestException('Validação de escopo indisponível.');
    await this.projectScope?.assertAllowed(data);
    await this.engineAuthority?.assertAllowed(data);
    const proposal = await this.repository.create(data);

    const privateEngine =
      proposal.targetType === ImprovementTargetType.MEMORY_ENGINE && (proposal.metadata?.engineOwner as { type?: string } | undefined)?.type === 'user';
    const privateOwner = privateEngine ? (proposal.metadata?.engineOwner as { id: string }).id : null;
    if (this.createNotificationUseCase) {
      void this.createNotificationUseCase.execute({
        type: NotificationType.IMPROVEMENT_PROPOSAL,
        title: privateEngine ? 'Private memory engine improvement' : proposal.title,
        description: privateEngine ? null : proposal.rationale,
        metadata: {
          proposalId: proposal.id,
          targetType: proposal.targetType,
          targetId: proposal.targetId,
          targetName: privateEngine ? null : proposal.targetName,
          status: proposal.status,
          ...(privateEngine ? { memoryPrincipalId: privateOwner } : (proposal.metadata ?? {})),
        },
      });
    }

    const prefs = this.getNotificationPreferencesUseCase ? await this.getNotificationPreferencesUseCase.execute() : null;
    const canAutoApply = this.approvalPolicy ? await this.approvalPolicy.canAutoApply(data.projectId ?? null) : true;

    if (data.metadata?.requiresReview !== true && prefs?.autoApplyImprovementProposals && canAutoApply && this.applyImprovementProposalUseCase) {
      try {
        const { proposal: applied } = await this.applyImprovementProposalUseCase.execute(proposal.id);
        return applied;
      } catch (error) {
        this.logger?.warn(`Auto-apply failed for improvement proposal ${proposal.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    // If auto-apply was not performed and proposal is still pending, notify approvers
    if (prefs?.autoApplyImprovementProposals && !canAutoApply && this.createNotificationUseCase) {
      void this.createNotificationUseCase.execute({
        type: NotificationType.IMPROVEMENT_AWAITING_APPROVAL,
        title: `Proposta aguarda aprovação: ${proposal.title}`,
        description: 'A aprovação automática requer permissão de admin do projeto.',
        metadata: {
          proposalId: proposal.id,
          projectId: data.projectId ?? null,
          targetType: proposal.targetType,
          targetId: proposal.targetId,
          targetName: proposal.targetName,
        },
      });
    }

    return proposal;
  }
}
