import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy, Optional } from '@nestjs/common';
import { HttpAdapterHost, ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { type Subscription, take } from 'rxjs';
import { DataSource } from 'typeorm';
import { LocalBootstrapState } from '@/server/shared/database/local-bootstrap-state.service';
import { withSkillStartupPhase } from '@/server/shared/helpers/skill-startup-observability';
import { SystemAgenciesSeed } from '../agencies/outbound/seed/system-agencies.seed';
import { ContextCompressorAgentSeed } from '../agents/outbound/seed/context-compressor-agent.seed';
import { ConversationTitlerAgentSeed } from '../agents/outbound/seed/conversation-titler-agent.seed';
import { GlobalDefaultAgentSeed } from '../agents/outbound/seed/global-default-agent.seed';
import { ImprovementManagerAgentSeed } from '../agents/outbound/seed/improvement-manager-agent.seed';
import { MemoryManagerAgentSeed } from '../agents/outbound/seed/memory-manager-agent.seed';
import { DotAgentsHooksSeed } from '../hooks/outbound/migration/dotagents-hooks.seed';
import { HistoryTriggerService } from '../memories/domain/services/history-trigger.service';
import { LegacyHomeProjectCleanupSeed } from '../projects/outbound/seed/legacy-home-project-cleanup.seed';
import { ProjectsCatalogSeed } from '../projects/outbound/seed/projects-catalog.seed';
import { UserConfigSeed } from '../providers/outbound/seed/user-config.seed';
import { SkillsRegistry } from '../skills/outbound/adapters/skill.registry';
import { CoreSkillsSeed } from '../skills/outbound/seed/core-skills.seed';
import { ToolBootstrapService } from '../tools/outbound/bootstrap/tool-bootstrap.service';
import { TriggerRuntimeRegistrationAdapter } from '../triggers/outbound/adapters/trigger-runtime-registration.adapter';
import { PostListenBootstrapRunner } from './post-listen-bootstrap.runner';

/** Serializes minimal pre-listen repair, then post-listen migrations and canonical seeds. */
@Injectable()
export class LilkaBootstrapOrchestrator implements OnApplicationBootstrap, OnModuleDestroy {
  private deferredBootstrap?: Promise<void>;
  private listenSubscription?: Subscription;

  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly postListenBootstrap: PostListenBootstrapRunner,
    private readonly runtimeRegistration: TriggerRuntimeRegistrationAdapter,
    @Optional() private readonly historyTriggers?: HistoryTriggerService,
    @Optional() private readonly bootstrapState?: LocalBootstrapState,
    @Optional() private readonly adapterHost?: HttpAdapterHost,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await withSkillStartupPhase(this.dataSource, 'bootstrap-pre-listen', async () => {
      // Default projects may create their assistant before deferred migration runs.
      await this.moduleRef.get(CoreSkillsSeed, { strict: false }).runBootstrap();
    });
    // Canonical seeding starts only after the HTTP server accepts connections.
    if (this.listenSubscription) return;
    if (!this.adapterHost || this.adapterHost.listening) {
      void this.runDeferredBootstrap();
      return;
    }
    this.listenSubscription = this.adapterHost.listen$.pipe(take(1)).subscribe(() => {
      void this.runDeferredBootstrap();
    });
  }

  onModuleDestroy(): void {
    this.listenSubscription?.unsubscribe();
    this.listenSubscription = undefined;
  }

  runDeferredBootstrap(): Promise<void> {
    this.deferredBootstrap ??= withSkillStartupPhase(this.dataSource, 'bootstrap-deferred', async () => {
      try {
        await this.postListenBootstrap.runAll();
        await this.historyTriggers?.sync();
        await this.runtimeRegistration.syncRuntime();
        await this.moduleRef.get(LegacyHomeProjectCleanupSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(GlobalDefaultAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(UserConfigSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(ContextCompressorAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(ConversationTitlerAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(MemoryManagerAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(ImprovementManagerAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(SystemAgenciesSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(DotAgentsHooksSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(ProjectsCatalogSeed, { strict: false }).runBootstrap();
        // Deferred seeds can introduce native resources on an existing install.
        await this.moduleRef.get(SkillsRegistry, { strict: false }).runBootstrap();
        await this.moduleRef.get(ToolBootstrapService, { strict: false }).runBootstrap();
        this.bootstrapState?.markComplete();
      } catch (error) {
        console.error(
          JSON.stringify({
            event: 'lilka-deferred-bootstrap-failed',
            details: error instanceof Error ? error.message : String(error),
          }),
        );
        throw error;
      }
    });
    return this.deferredBootstrap;
  }

  whenDeferredBootstrapComplete(): Promise<void> {
    return this.deferredBootstrap ?? Promise.resolve();
  }
}
