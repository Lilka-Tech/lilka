import type { ProjectEntity } from '../entities/project.entity';
import type { ProjectMemberEntity } from '../entities/project-member.entity';

export abstract class ProjectRepository {
  abstract findById(id: string): Promise<ProjectEntity | null>;
  abstract findByInviteCode(code: string): Promise<ProjectEntity | null>;
  abstract findByOwnerId(ownerId: string): Promise<ProjectEntity[]>;
  abstract findByMemberId(userId: string): Promise<ProjectEntity[]>;
  abstract save(project: Partial<ProjectEntity>): Promise<ProjectEntity>;
  abstract createWithOwnerMember(project: Partial<ProjectEntity>, ownerId: string): Promise<ProjectEntity>;
  abstract updateSnapshotIfVersionMatches(id: string, expectedVersion: number, snapshot: Record<string, unknown>): Promise<ProjectEntity | null>;
  abstract delete(id: string): Promise<void>;
  abstract findMember(projectId: string, userId: string): Promise<ProjectMemberEntity | null>;
  abstract addMember(data: Partial<ProjectMemberEntity>): Promise<ProjectMemberEntity>;
  abstract findMembers(projectId: string): Promise<ProjectMemberEntity[]>;
}
