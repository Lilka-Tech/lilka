import { Injectable, type OnApplicationBootstrap, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { LocalBootstrapState } from '@/server/shared/database/local-bootstrap-state.service';
import { withSkillStartupPhase } from '@/server/shared/helpers/skill-startup-observability';
import { SystemAgenciesSeed } from '../agencies/outbound/seed/system-agencies.seed';
import { ContextCompressorAgentSeed } from '../agents/outbound/seed/context-compressor-agent.seed';
import { ConversationTitlerAgentSeed } from '../agents/outbound/seed/conversation-titler-agent.seed';
import { ImprovementManagerAgentSeed } from '../agents/outbound/seed/improvement-manager-agent.seed';
import { MemoryManagerAgentSeed } from '../agents/outbound/seed/memory-manager-agent.seed';
import { DotAgentsHooksSeed } from '../hooks/outbound/migration/dotagents-hooks.seed';
import { HistoryTriggerService } from '../memories/domain/services/history-trigger.service';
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
    private readonly runtimeRegistration: TriggerRuntimeRegistrationAdapter,
    @Optional() private readonly historyTriggers?: HistoryTriggerService,
    @Optional() private readonly bootstrapState?: LocalBootstrapState,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await withSkillStartupPhase(this.dataSource, 'bootstrap-pre-listen', async () => {
      // Default projects may create their assistant before deferred migration runs.
      await this.moduleRef.get(CoreSkillsSeed, { strict: false }).runBootstrap();
    });
  }

  runDeferredBootstrap(): Promise<void> {
    this.deferredBootstrap ??= withSkillStartupPhase(this.dataSource, 'bootstrap-deferred', async () => {
      try {
        await this.postListenBootstrap.runAll();
        await this.historyTriggers?.sync();
        await this.runtimeRegistration.syncRuntime();
        await this.moduleRef.get(ContextCompressorAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(ConversationTitlerAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(MemoryManagerAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(ImprovementManagerAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(SystemAgenciesSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(DotAgentsHooksSeed, { strict: false }).runBootstrap();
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
