import { Injectable } from '@nestjs/common';
import { ProjectSystemSeedContract } from '@/server/lilka/projects/domain/contracts/project-system-seed.contract';

/**
 * Global-first lilkagent policy: project creation does not auto-seed a
 * per-project lilkagent clone. Projects use the global lilkagent by default
 * unless one is explicitly imported or linked into the project.
 */
@Injectable()
export class ProjectLilkagentSeedAdapter extends ProjectSystemSeedContract {
  seedForProject(_projectId: string): Promise<void> {
    return Promise.resolve();
  }
}
