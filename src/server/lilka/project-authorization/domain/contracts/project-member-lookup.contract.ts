import type { MemberRole } from '../types/member-role.type';

export interface ProjectMemberInfo {
  id: string;
  projectId: string;
  userId: string;
  role: MemberRole;
  joinedAt: Date;
}

export abstract class ProjectMemberLookupContract {
  abstract findMember(projectId: string, userId: string): Promise<ProjectMemberInfo | null>;
  abstract findMembersByProject(projectId: string): Promise<ProjectMemberInfo[]>;
}
