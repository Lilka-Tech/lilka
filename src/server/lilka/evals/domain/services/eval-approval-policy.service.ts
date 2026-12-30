import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { AutoApplyEvalPolicy } from '@/server/shared/enums/evals/auto-apply-eval-policy.enum';

/** Autoapproval never substitutes for server-side owner authorization. */
@Injectable()
export class EvalApprovalPolicyService {
  constructor(
    @Optional() private readonly projectRepository?: ProjectRepository,
    @InjectPinoLogger(EvalApprovalPolicyService.name)
    @Optional()
    private readonly logger?: PinoLogger,
    @Optional() private readonly access?: MemoryEngineAccessService,
  ) {}

  /**
   * Returns `true` if auto-apply is permitted for the given project.
   * When `projectId` is null (global context), auto-apply is allowed.
   */
  async canAutoApply(projectId: string | null): Promise<boolean> {
    // No project context → global preference applies
    if (!projectId) return true;

    // If we can't look up the project (module not imported), allow by default
    if (!this.projectRepository) return false;

    const project = await this.projectRepository.findById(projectId);
    if (!project) {
      this.logger?.warn(`EvalApprovalPolicy: project ${projectId} not found, denying auto-apply`);
      return false;
    }

    // Non-shared (local-only) projects: single user is always the owner
    if (!project.remoteId) return true;

    // Shared projects: trust that the UI gate prevented non-admin users from
    // enabling auto-apply. The backend allows it when a shared project is
    // properly linked (has remoteId and ownerId set).
    if (this.access) {
      try {
        await this.access.resolve({ scopeType: MemoryStoreScopeType.PROJECT, projectId }, true);
        return true;
      } catch {
        return false;
      }
    }

    // Shared project without ownerId (shouldn't happen) — deny as safety fallback
    this.logger?.warn(`EvalApprovalPolicy: shared project ${projectId} has no ownerId, denying auto-apply`);
    return false;
  }

  canAutoApplyWithPolicy(input: { policy: AutoApplyEvalPolicy; projectId: string | null; hasPassingEval: boolean }): Promise<boolean> {
    if (input.policy === AutoApplyEvalPolicy.OFF) return Promise.resolve(false);
    if (input.policy === AutoApplyEvalPolicy.ONLY_WHEN_EVAL_PASSES && !input.hasPassingEval) return Promise.resolve(false);
    return this.canAutoApply(input.projectId);
  }
}
