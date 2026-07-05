import type { ProjectEntity } from '../../domain/entities/project.entity';

export function toProjectOutput(project: ProjectEntity) {
  return {
    id: project.id,
    name: project.name,
    icon: project.icon,
      image: project.image,
    description: project.description,
    visibility: project.visibility,
    ownerId: project.ownerId,
    inviteCode: project.inviteCode,
    snapshot: project.snapshot,
    version: project.version,
    createdAt: project.createdAt instanceof Date ? project.createdAt.toISOString() : String(project.createdAt),
    updatedAt: project.updatedAt instanceof Date ? project.updatedAt.toISOString() : String(project.updatedAt),
  };
}

export function toProjectListOutput(projects: ProjectEntity[]) {
  return projects.map(toProjectOutput);
}

export function toMutationSuccessOutput() {
  return { success: true };
}
