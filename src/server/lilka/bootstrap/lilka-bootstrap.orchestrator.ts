import { Injectable, type OnApplicationBootstrap, Optional } from '@nestjs/common';
import { SystemAgenciesSeed } from '../agencies/outbound/seed/system-agencies.seed';
import { HistoryTriggerService } from '../memories/domain/services/history-trigger.service';
import { HistoryTriggerSchemaMigrationSeed } from '../memories/outbound/seed/history-trigger-schema-migration.seed';
import { AssignOrphansToDefaultProjectSeed } from '../projects/outbound/seed/assign-orphans-to-default-project.seed';
import { SystemBehaviorMigrationSeed } from '../system-behaviors/outbound/seed/system-behavior-migration.seed';
import { TriggerRuntimeRegistrationAdapter } from '../triggers/outbound/adapters/trigger-runtime-registration.adapter';

/** Serializes ownership repair, canonical seeds, then runtime registration. */
@Injectable()
export class LilkaBootstrapOrchestrator implements OnApplicationBootstrap {
  constructor(
    private readonly orphanSeed: AssignOrphansToDefaultProjectSeed,
    private readonly systemAgenciesSeed: SystemAgenciesSeed,
    private readonly runtimeRegistration: TriggerRuntimeRegistrationAdapter,
    @Optional() private readonly historyMigration?: HistoryTriggerSchemaMigrationSeed,
    @Optional() private readonly historyTriggers?: HistoryTriggerService,
    @Optional() private readonly behaviorMigration?: SystemBehaviorMigrationSeed,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.historyMigration?.onApplicationBootstrap();
    await this.orphanSeed.runBootstrap();
    await this.systemAgenciesSeed.runBootstrap();
    await this.behaviorMigration?.ensureTitleAgencies();
    await this.historyTriggers?.sync();
    await this.runtimeRegistration.syncRuntime();
  }
}
