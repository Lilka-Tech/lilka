import { Injectable } from '@nestjs/common';
import { ProjectSystemSeedContract } from '@/server/lilka/projects/domain/contracts/project-system-seed.contract';
import { ProjectLilkagentSeedService } from '../../application/services/project-lilkagent.seed.service';

/** Binds project creation to the per-project lilkagent bootstrap agent. */
@Injectable()
export class ProjectLilkagentSeedAdapter extends ProjectSystemSeedContract {
  constructor(private readonly lilkagentSeed: ProjectLilkagentSeedService) {
    super();
  }

  async seedForProject(projectId: string): Promise<void> {
    await this.lilkagentSeed.ensureForProject(projectId);
  }
}
