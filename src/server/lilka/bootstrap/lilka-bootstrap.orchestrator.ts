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
    const logStep = (step: string, stepMs: number) => {
      // #region agent log
      fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
        body: JSON.stringify({
          sessionId: '853203',
          runId: process.env.LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
          hypothesisId: 'C',
          location: 'src/server/lilka/bootstrap/lilka-bootstrap.orchestrator.ts',
          message: 'bootstrap-orchestrator-step',
          data: { step, stepMs },
          timestamp: Date.now(),
        }),
      }).catch(() => {});
      // #endregion
    };
    const runStep = async (step: string, fn: () => Promise<void>) => {
      const t0 = performance.now();
      await fn();
      logStep(step, Math.round(performance.now() - t0));
    };
    await runStep('historyMigration', async () => {
      await this.historyMigration?.onApplicationBootstrap();
    });
    await runStep('orphanSeed', () => this.orphanSeed.runBootstrap());
    await runStep('systemAgenciesSeed', () => this.systemAgenciesSeed.runBootstrap());
    await runStep('historyTriggersSync', async () => {
      await this.historyTriggers?.sync();
    });
    await runStep('runtimeRegistration', () => this.runtimeRegistration.syncRuntime());
    this.bootstrapState?.markComplete();
    logStep('markComplete', 0);
  }
}
