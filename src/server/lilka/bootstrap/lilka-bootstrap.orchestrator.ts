import { Injectable, type OnApplicationBootstrap, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { SystemAgenciesSeed } from '../agencies/outbound/seed/system-agencies.seed';
import { ConversationTitlerAgentSeed } from '../agents/outbound/seed/conversation-titler-agent.seed';
import { ImprovementManagerAgentSeed } from '../agents/outbound/seed/improvement-manager-agent.seed';
import { MemoryManagerAgentSeed } from '../agents/outbound/seed/memory-manager-agent.seed';
import { LocalBootstrapState } from '../database/local-bootstrap-state.service';
import { HistoryTriggerService } from '../memories/domain/services/history-trigger.service';
import { AssignOrphansToDefaultProjectSeed } from '../projects/outbound/seed/assign-orphans-to-default-project.seed';
import { CoreSkillsSeed } from '../skills/outbound/seed/core-skills.seed';
import { SkillsRegistry } from '../skills/outbound/adapters/skill.registry';
import { ToolBootstrapService } from '../tools/outbound/bootstrap/tool-bootstrap.service';
import { TriggerRuntimeRegistrationAdapter } from '../triggers/outbound/adapters/trigger-runtime-registration.adapter';
import { PostListenBootstrapRunner } from './post-listen-bootstrap.runner';

/** Serializes minimal pre-listen repair, then post-listen migrations and canonical seeds. */
@Injectable()
export class LilkaBootstrapOrchestrator implements OnApplicationBootstrap {
  private deferredBootstrap?: Promise<void>;

  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly postListenBootstrap: PostListenBootstrapRunner,
    private readonly orphanSeed: AssignOrphansToDefaultProjectSeed,
    private readonly systemAgenciesSeed: SystemAgenciesSeed,
    private readonly runtimeRegistration: TriggerRuntimeRegistrationAdapter,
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
    await runStep('orphanSeed', () => this.orphanSeed.runBootstrap());
  }

  runDeferredBootstrap(): Promise<void> {
    this.deferredBootstrap ??= (async () => {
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
            message: 'deferred-bootstrap-step',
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
      // #region agent log
      fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
        body: JSON.stringify({
          sessionId: '853203',
          runId: process.env.LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
          hypothesisId: 'C',
          location: 'src/server/lilka/bootstrap/lilka-bootstrap.orchestrator.ts',
          message: 'deferred-bootstrap-start',
          data: {},
          timestamp: Date.now(),
        }),
      }).catch(() => {});
      // #endregion
      const startedAt = performance.now();
      try {
        await this.postListenBootstrap.runAll((step, stepMs) => logStep(`postListen:${step}`, stepMs));
        await runStep('historyTriggersSync', async () => {
          await this.historyTriggers?.sync();
        });
        await runStep('runtimeRegistration', () => this.runtimeRegistration.syncRuntime());
        this.bootstrapState?.markComplete();
        logStep('markComplete', 0);
        await runStep('memoryManagerAgents', () => this.moduleRef.get(MemoryManagerAgentSeed, { strict: false }).runBootstrap());
        await runStep('improvementManagerAgent', () => this.moduleRef.get(ImprovementManagerAgentSeed, { strict: false }).runBootstrap());
        await runStep('conversationTitlerAgent', () => this.moduleRef.get(ConversationTitlerAgentSeed, { strict: false }).runBootstrap());
        await runStep('coreSkills', () => this.moduleRef.get(CoreSkillsSeed, { strict: false }).runBootstrap());
        await runStep('skillsRegistry', () => this.moduleRef.get(SkillsRegistry, { strict: false }).runBootstrap());
        await runStep('toolBootstrap', () => this.moduleRef.get(ToolBootstrapService, { strict: false }).runBootstrap());
        await runStep('systemAgenciesSeed', () => this.systemAgenciesSeed.runBootstrap());
        const stepMs = Math.round(performance.now() - startedAt);
        // #region agent log
        fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
          body: JSON.stringify({
            sessionId: '853203',
            runId: process.env.LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
            hypothesisId: 'C',
            location: 'src/server/lilka/bootstrap/lilka-bootstrap.orchestrator.ts',
            message: 'deferred-bootstrap-done',
            data: { stepMs },
            timestamp: Date.now(),
          }),
        }).catch(() => {});
        // #endregion
      } catch (error) {
        console.error(
          JSON.stringify({
            event: 'lilka-deferred-bootstrap-failed',
            details: error instanceof Error ? error.message : String(error),
          }),
        );
        throw error;
      }
    })();
    return this.deferredBootstrap;
  }

  whenDeferredBootstrapComplete(): Promise<void> {
    return this.deferredBootstrap ?? Promise.resolve();
  }
}
