import type { ProjectSharingStatus } from '../entities/project-sharing-state.entity';

export interface ProjectSharingStateSnapshot {
  projectId: string;
  tenantId: string;
  status: ProjectSharingStatus;
  readOnlySince: Date | null;
  retentionEndsAt: Date | null;
}

/**
 * Persistence contract for the standalone retention policy. Event-driven runtime integration is
 * not active; the request boundary independently enforces paid write entitlement.
 */
export abstract class ProjectSharingStateRepository {
  abstract find(projectId: string): Promise<ProjectSharingStateSnapshot | null>;
  abstract upsert(state: ProjectSharingStateSnapshot): Promise<ProjectSharingStateSnapshot>;
}

function retentionDays(): number {
  return Number(process.env.CLOUD_PROJECT_RETENTION_DAYS ?? 30);
}

/**
 * Applies the downgrade/expiration lifecycle for shared project files (CLOUD-10..12): read-only on
 * downgrade, read preserved during the retention window, archive once retention elapses. Reuses the
 * state + grace-period pattern of CloudDataLifecycleService (not the service itself, which deletes a
 * whole tenant); scoped per project via env CLOUD_PROJECT_RETENTION_DAYS (default 30).
 */
export class CloudProjectSharingLifecycleService {
  constructor(private readonly states: ProjectSharingStateRepository) {}

  async enterReadOnly(projectId: string, tenantId: string, _reason: 'downgrade' | 'expired', at: Date): Promise<ProjectSharingStateSnapshot> {
    const retentionEndsAt = new Date(at.getTime() + retentionDays() * 24 * 60 * 60 * 1000);
    return this.states.upsert({
      projectId,
      tenantId,
      status: 'read_only',
      readOnlySince: at,
      retentionEndsAt,
    });
  }

  async archiveIfRetentionElapsed(projectId: string, now: Date): Promise<boolean> {
    const state = await this.states.find(projectId);
    if (!state || state.status !== 'read_only' || !state.retentionEndsAt) return false;
    if (now < state.retentionEndsAt) return false;
    await this.states.upsert({ ...state, status: 'archived' });
    return true;
  }
}
