import type { ProjectEntity } from '../../domain/entities/project.entity';
import type { ProjectInviteEntity } from '../../domain/entities/project-invite.entity';

export function toProjectOutput(project: ProjectEntity) {
  return {
    id: project.id,
    name: project.name,
    emoji: project.emoji,
    description: project.description,
    visibility: project.visibility,
    ownerId: project.ownerId,
    role: project.membershipRole ?? null,
    snapshot: project.snapshot,
    version: project.version,
    createdAt: project.createdAt instanceof Date ? project.createdAt.toISOString() : String(project.createdAt),
    updatedAt: project.updatedAt instanceof Date ? project.updatedAt.toISOString() : String(project.updatedAt),
  };
}

export function toProjectInviteOutput(invite: ProjectInviteEntity) {
  return {
    id: invite.id,
    role: invite.role,
    expiresAt: invite.expiresAt.toISOString(),
    revokedAt: invite.revokedAt?.toISOString() ?? null,
    createdAt: invite.createdAt.toISOString(),
  };
}

export function toProjectListOutput(projects: ProjectEntity[]) {
  return projects.map(toProjectOutput);
}

export function toMutationSuccessOutput() {
  return { success: true };
}
