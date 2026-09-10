import { Injectable } from '@nestjs/common';
import { ProjectSystemSeedContract } from '@/server/lilka/projects/domain/contracts/project-system-seed.contract';
import { SystemAgenciesSeed } from '../seed/system-agencies.seed';

/**
 * Binds the projects domain seeding hook to the concrete SystemAgenciesSeed so a newly created
 * project immediately owns the mandatory system agencies with paused triggers.
 */
@Injectable()
export class ProjectSystemSeedAdapter extends ProjectSystemSeedContract {
  constructor(private readonly systemAgenciesSeed: SystemAgenciesSeed) {
    super();
  }

  async seedForProject(projectId: string): Promise<void> {
    // New projects never carry the canonical fixed-ID agencies; they always use generated IDs.
    await this.systemAgenciesSeed.seedForProject(projectId, false);
  }
}
