import { Injectable, type OnApplicationBootstrap, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ContextCompressorAgentSeed } from '../agents/outbound/seed/context-compressor-agent.seed';
import { LocalBootstrapState } from '../database/local-bootstrap-state.service';
import { HistoryTriggerService } from '../memories/domain/services/history-trigger.service';
import { AssignOrphansToDefaultProjectSeed } from '../projects/outbound/seed/assign-orphans-to-default-project.seed';
import { SkillsRegistry } from '../skills/outbound/adapters/skill.registry';
import { CoreSkillsSeed } from '../skills/outbound/seed/core-skills.seed';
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
    private readonly runtimeRegistration: TriggerRuntimeRegistrationAdapter,
    @Optional() private readonly historyTriggers?: HistoryTriggerService,
    @Optional() private readonly bootstrapState?: LocalBootstrapState,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.orphanSeed.runBootstrap();
  }

  runDeferredBootstrap(): Promise<void> {
    this.deferredBootstrap ??= (async () => {
      try {
        await this.postListenBootstrap.runAll();
        await this.historyTriggers?.sync();
        await this.runtimeRegistration.syncRuntime();
        this.bootstrapState?.markComplete();
        await this.moduleRef.get(ContextCompressorAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(CoreSkillsSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(SkillsRegistry, { strict: false }).runBootstrap();
        await this.moduleRef.get(ToolBootstrapService, { strict: false }).runBootstrap();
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
