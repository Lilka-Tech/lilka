import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { SystemAgenciesSeed } from '../agencies/outbound/seed/system-agencies.seed';
import { DefaultCommandsSeed } from '../commands/outbound/seed/default-commands.seed';
import { AssignOrphansToDefaultProjectSeed } from '../projects/outbound/seed/assign-orphans-to-default-project.seed';
import { TriggerRuntimeRegistrationAdapter } from '../triggers/outbound/adapters/trigger-runtime-registration.adapter';

/** Serializes ownership repair, canonical seeds, then runtime registration. */
@Injectable()
export class LilkaBootstrapOrchestrator implements OnApplicationBootstrap {
  constructor(
    private readonly orphanSeed: AssignOrphansToDefaultProjectSeed,
    private readonly defaultCommandsSeed: DefaultCommandsSeed,
    private readonly systemAgenciesSeed: SystemAgenciesSeed,
    private readonly runtimeRegistration: TriggerRuntimeRegistrationAdapter,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.orphanSeed.runBootstrap();
    await this.defaultCommandsSeed.runBootstrap();
    await this.systemAgenciesSeed.runBootstrap();
    await this.runtimeRegistration.syncRuntime();
  }
}
