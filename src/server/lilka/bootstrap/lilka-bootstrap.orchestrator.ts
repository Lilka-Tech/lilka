import { Injectable, type OnApplicationBootstrap, Optional } from '@nestjs/common';
import { SystemAgenciesSeed } from '../agencies/outbound/seed/system-agencies.seed';
import { LocalBootstrapState } from '../database/local-bootstrap-state.service';
import { HistoryTriggerService } from '../memories/domain/services/history-trigger.service';
import { HistoryTriggerSchemaMigrationSeed } from '../memories/outbound/seed/history-trigger-schema-migration.seed';
import { AssignOrphansToDefaultProjectSeed } from '../projects/outbound/seed/assign-orphans-to-default-project.seed';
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
    @Optional() private readonly bootstrapState?: LocalBootstrapState,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.historyMigration?.onApplicationBootstrap();
    await this.orphanSeed.runBootstrap();
    await this.systemAgenciesSeed.runBootstrap();
    await this.historyTriggers?.sync();
    await this.runtimeRegistration.syncRuntime();
    this.bootstrapState?.markComplete();
  }
}
