import type { UUID } from '@/server/shared/types/uuid';

export abstract class ProjectLinkContract {
  abstract linkAgentToProject(projectId: UUID, agentId: UUID): Promise<void>;
  abstract unlinkAgentFromAllProjects(agentId: UUID): Promise<void>;
}
