import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { GetNotificationPreferencesUseCase } from '@/server/lilka/notifications/domain/use-cases/get-notification-preferences.use-case';
import { applySkillFilePatches, type SkillPackageFile, validateLearningSkillPackage } from '@/server/lilka/skills/domain/services/skill-learning-package';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { AutoApplyEvalPolicy } from '@/server/shared/enums/evals/auto-apply-eval-policy.enum';
import { EvalRunStatus } from '@/server/shared/enums/evals/eval-run-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { assertSafeLearningPayload } from '@/server/shared/helpers/learning-payload-safety.helper';
import type { EvalProposalEntity } from '../entities/eval-proposal.entity';
import { type EvalProposalCreateData, EvalProposalRepository } from '../repositories/eval-proposal.repository';
import { EvalRunRepository } from '../repositories/eval-run.repository';
import { EvalApprovalPolicyService } from '../services/eval-approval-policy.service';
import { EvalProjectScopeService } from '../services/eval-project-scope.service';
import { MemoryEngineProposalAuthorityService } from '../services/memory-engine-proposal-authority.service';
import { ApplyEvalProposalUseCase } from './apply-eval-proposal.use-case';

@Injectable()
export class CreateEvalProposalUseCase {
  constructor(
    private readonly repository: EvalProposalRepository,
    @Optional() private readonly createNotificationUseCase?: CreateNotificationUseCase,
    @Optional() private readonly getNotificationPreferencesUseCase?: GetNotificationPreferencesUseCase,
    @Optional() private readonly applyEvalProposalUseCase?: ApplyEvalProposalUseCase,
    @Optional() private readonly approvalPolicy?: EvalApprovalPolicyService,
    @InjectPinoLogger(CreateEvalProposalUseCase.name)
    @Optional()
    private readonly logger?: PinoLogger,
    @Optional() private readonly projectScope?: EvalProjectScopeService,
    @Optional() private readonly engineAuthority?: MemoryEngineProposalAuthorityService,
    @Optional() private readonly querySkill?: QuerySkillByIdUseCase,
    @Optional() private readonly modules?: ModuleRef,
  ) {}

  /** Replay-safe: approval is the existing preference; validation belongs to appliers. */
  async applyAutomaticPolicy(id: string): Promise<void> {
    const proposal = await this.repository.findById(id);
    if (!proposal || proposal.status !== 'pending' || !this.applyEvalProposalUseCase || !this.getNotificationPreferencesUseCase || !this.approvalPolicy) return;
    // A validated script is not permission to discard a separate manual hold.
    if (proposal.metadata?.requiresReview === true) return;
    const change = proposal.proposedChange ?? {};
    if (proposal.targetType === EvalTargetType.SKILL) {
      try {
        let files: SkillPackageFile[];
        if (proposal.targetId) {
          if (!this.querySkill) return;
          const [skill, error] = await this.querySkill.execute(proposal.targetId);
          if (!skill || error || skill.originProjectId !== proposal.projectId) return;
          files = applySkillFilePatches(skill.files ?? [], change.filePatches);
        } else {
          if (!Array.isArray(change.files)) return;
          files = change.files as SkillPackageFile[];
        }
        // Examine the complete resulting package: a manifest-only edit can
        // change executable behavior even when no script file was patched.
        if (validateLearningSkillPackage(files).scripts.length) {
          const { SkillProposalValidationService } = await import('../services/skill-proposal-validation.service.js');
          const validator = this.modules?.get(SkillProposalValidationService, { strict: false });
          if (!validator) return;
          await validator.assertValidated(id, files);
        }
      } catch {
        return;
      }
    }
    const prefs = await this.getNotificationPreferencesUseCase.execute();
    const policy = prefs.autoApplyEvalPolicy ?? AutoApplyEvalPolicy.OFF;
    const hasPassingEval = await this.hasPassingEvalForProposal(proposal);
    if (!(await this.approvalPolicy.canAutoApplyWithPolicy({ policy, projectId: proposal.projectId ?? null, hasPassingEval }))) return;
    try {
      await this.applyEvalProposalUseCase.execute(id);
    } catch (error) {
      this.logger?.warn(`Auto-apply requires reconciliation for proposal ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  async execute(data: EvalProposalCreateData): Promise<EvalProposalEntity> {
    assertSafeLearningPayload({ title: data.title, rationale: data.rationale, proposedChange: data.proposedChange });
    if (data.metadata?.compensationEffectId && data.source !== 'compensation') throw new BadRequestException('Compensation provenance is server-owned');
    if (data.source !== 'eval-engine' && (data.metadata?.learningSignalId || data.metadata?.learningPrincipalId))
      throw new BadRequestException('Learning provenance is server-owned.');
    if (data.projectId && !this.projectScope) throw new BadRequestException('Validação de escopo indisponível.');
    await this.projectScope?.assertAllowed(data);
    await this.engineAuthority?.assertAllowed(data);
    const proposal = await this.repository.create(data);

    const privateEngine =
      (proposal.targetType === EvalTargetType.MEMORY_ENGINE && (proposal.metadata?.engineOwner as { type?: string } | undefined)?.type === 'user') ||
      (proposal.targetType === EvalTargetType.MEMORY && (proposal.metadata?.memoryOwner as { type?: string } | undefined)?.type === 'user');
    const privateOwner = privateEngine ? ((proposal.metadata?.engineOwner ?? proposal.metadata?.memoryOwner) as { id: string }).id : null;
    if (this.createNotificationUseCase) {
      void this.createNotificationUseCase.execute({
        type: NotificationType.EVAL_PROPOSAL,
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
    const policy = prefs?.autoApplyEvalPolicy ?? AutoApplyEvalPolicy.OFF;
    const hasPassingEval = await this.hasPassingEvalForProposal(proposal);
    const canAutoApply = this.approvalPolicy ? await this.approvalPolicy.canAutoApply(data.projectId ?? null) : true;
    const policyAllowsAutoApply = policy === AutoApplyEvalPolicy.ALWAYS || (policy === AutoApplyEvalPolicy.ONLY_WHEN_EVAL_PASSES && hasPassingEval);

    if (data.source !== 'eval-engine' && data.metadata?.requiresReview !== true && policyAllowsAutoApply && canAutoApply && this.applyEvalProposalUseCase) {
      try {
        const { proposal: applied } = await this.applyEvalProposalUseCase.execute(proposal.id);
        return applied;
      } catch (error) {
        this.logger?.warn(`Auto-apply failed for eval proposal ${proposal.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    // If auto-apply was not performed and proposal is still pending, notify approvers
    if (policyAllowsAutoApply && !canAutoApply && this.createNotificationUseCase) {
      void this.createNotificationUseCase.execute({
        type: NotificationType.EVAL_AWAITING_APPROVAL,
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

  private async hasPassingEvalForProposal(proposal: EvalProposalEntity): Promise<boolean> {
    if (proposal.metadata?.evalPassed === true) return true;
    const runRepo = this.modules?.get(EvalRunRepository, { strict: false });
    if (!runRepo) return false;
    if (proposal.latestEvalRunId) {
      const run = await runRepo.findById(proposal.latestEvalRunId);
      if (run) return run.status === EvalRunStatus.COMPLETED && run.summaryJson?.thresholdPassed === true;
    }
    if (proposal.suiteSlug) {
      const runs = await runRepo.findAll({ projectId: proposal.projectId ?? null, suiteSlug: proposal.suiteSlug, limit: 1 });
      if (runs[0]) return runs[0].status === EvalRunStatus.COMPLETED && runs[0].summaryJson?.thresholdPassed === true;
    }
    return false;
  }
}
