import type { ProjectEntity } from '../entities/project.entity';
import type { ProjectInviteEntity } from '../entities/project-invite.entity';
import type { ProjectMemberEntity } from '../entities/project-member.entity';
import type { ProjectRole } from '../policies/project-access.policy';

export abstract class ProjectRepository {
  abstract findById(id: string, tenantId?: string): Promise<ProjectEntity | null>;
  abstract findByOwnerId(ownerId: string): Promise<ProjectEntity[]>;
  abstract findByMemberId(userId: string, tenantId?: string): Promise<ProjectEntity[]>;
  abstract save(project: Partial<ProjectEntity>): Promise<ProjectEntity>;
  abstract createWithOwnerMember(project: Partial<ProjectEntity>, ownerId: string): Promise<ProjectEntity>;
  abstract updateSnapshotIfVersionMatches(id: string, expectedVersion: number, snapshot: Record<string, unknown>): Promise<ProjectEntity | null>;
  abstract delete(id: string): Promise<void>;
  abstract findMember(projectId: string, userId: string): Promise<ProjectMemberEntity | null>;
  abstract addMember(data: Partial<ProjectMemberEntity>): Promise<ProjectMemberEntity>;
  abstract findMembers(projectId: string): Promise<ProjectMemberEntity[]>;
  abstract updateMemberRole(projectId: string, userId: string, role: ProjectRole): Promise<boolean>;
  abstract removeMember(projectId: string, userId: string): Promise<boolean>;
  abstract createInvite(data: Partial<ProjectInviteEntity>): Promise<ProjectInviteEntity>;
  abstract findInvites(projectId: string): Promise<ProjectInviteEntity[]>;
  abstract revokeInvite(projectId: string, inviteId: string, revokedAt: Date): Promise<boolean>;
  /** Atomically verifies an active shared-project invite and joins exactly once. */
  abstract joinByActiveInvite(
    tokenHash: string,
    userId: string,
    now: Date,
    tenantId?: string,
  ): Promise<{ status: 'joined'; project: ProjectEntity } | { status: 'already-member'; project: ProjectEntity } | { status: 'invalid' }>;
}
