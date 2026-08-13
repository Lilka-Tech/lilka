import type { UUID } from '@/server/shared/types/uuid';

export abstract class ProjectAgencyLinkContract {
  abstract linkAgencyToProject(projectId: UUID, agencyId: UUID): Promise<void>;
  abstract unlinkAgencyFromAllProjects(agencyId: UUID): Promise<void>;
}
