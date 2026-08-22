import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';

/**
 * Determines whether auto-apply is permitted for a given project context.
 *
 * In the local (desktop) single-user context:
 * - Non-shared projects always allow auto-apply (the single user is the owner).
 * - Shared projects allow auto-apply only because the desktop user who enabled
 *   the toggle is necessarily the owner or an admin — the UI disables the toggle
 *   for non-admin members.
 *
 * The primary enforcement layer is the client-side toggle gate (disabled for
 * non-admin users via `useProjectMembership`). This server-side service acts as
 * a secondary guard and an extension point for future multi-user backends.
 */
@Injectable()
export class ImprovementApprovalPolicyService {
  constructor(
    @Optional() private readonly projectRepository?: ProjectRepository,
    @InjectPinoLogger(ImprovementApprovalPolicyService.name)
    @Optional()
    private readonly logger?: PinoLogger,
  ) {}

  /**
   * Returns `true` if auto-apply is permitted for the given project.
   * When `projectId` is null (global context), auto-apply is allowed.
   */
  async canAutoApply(projectId: string | null): Promise<boolean> {
    // No project context → global preference applies
    if (!projectId) return true;

    // If we can't look up the project (module not imported), allow by default
    if (!this.projectRepository) return true;

    const project = await this.projectRepository.findById(projectId);
    if (!project) {
      this.logger?.warn(`ImprovementApprovalPolicy: project ${projectId} not found, denying auto-apply`);
      return false;
    }

    // Non-shared (local-only) projects: single user is always the owner
    if (!project.remoteId) return true;

    // Shared projects: trust that the UI gate prevented non-admin users from
    // enabling auto-apply. The backend allows it when a shared project is
    // properly linked (has remoteId and ownerId set).
    if (project.ownerId) return true;

    // Shared project without ownerId (shouldn't happen) — deny as safety fallback
    this.logger?.warn(`ImprovementApprovalPolicy: shared project ${projectId} has no ownerId, denying auto-apply`);
    return false;
  }
}
