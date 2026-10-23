import {InjectDataSource} from '@nestjs/typeorm';
import {DataSource} from 'typeorm';
import {withSkillStartupPhase} from '@/server/shared/helpers/skill-startup-observability';
import { Injectable, type OnApplicationBootstrap, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { SystemAgenciesSeed } from '../agencies/outbound/seed/system-agencies.seed';
import { ContextCompressorAgentSeed } from '../agents/outbound/seed/context-compressor-agent.seed';
import { ConversationTitlerAgentSeed } from '../agents/outbound/seed/conversation-titler-agent.seed';
import { ImprovementManagerAgentSeed } from '../agents/outbound/seed/improvement-manager-agent.seed';
import { MemoryManagerAgentSeed } from '../agents/outbound/seed/memory-manager-agent.seed';
import { LocalBootstrapState } from '../database/local-bootstrap-state.service';
import { DeterministicHooksMigrationSeed } from '../hooks/outbound/migration/deterministic-hooks-migration.seed';
import { HookDefinitionDecisionPreludeSeed } from '../hooks/outbound/migration/hook-definition-decision-prelude.seed';
import { HistoryTriggerService } from '../memories/domain/services/history-trigger.service';
import { AssignOrphansToDefaultProjectSeed } from '../projects/outbound/seed/assign-orphans-to-default-project.seed';
import { ProjectSystemOneSettingsSeed } from '../projects/outbound/seed/project-system-one-settings.seed';
import { SyncProjectAgencyLinksSeed } from '../projects/outbound/seed/sync-project-agency-links.seed';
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
    @Optional() @InjectDataSource() private readonly dataSource?:DataSource,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await withSkillStartupPhase(this.dataSource,'bootstrap-pre-listen',async()=>{
    await this.moduleRef.get(ProjectSystemOneSettingsSeed, { strict: false }).runBootstrap();
    await this.moduleRef.get(HookDefinitionDecisionPreludeSeed, { strict: false }).runBootstrap();
    await this.moduleRef.get(DeterministicHooksMigrationSeed, { strict: false }).runBootstrap();
    await this.moduleRef.get(SyncProjectAgencyLinksSeed, { strict: false }).runBootstrap();
    // Default projects may create their assistant before deferred migration runs.
    await this.moduleRef.get(CoreSkillsSeed, { strict: false }).runBootstrap();
    await this.orphanSeed.runBootstrap();
    });
  }

  runDeferredBootstrap(): Promise<void> {
    this.deferredBootstrap ??= withSkillStartupPhase(this.dataSource,'bootstrap-deferred',async () => {
      try {
        await this.postListenBootstrap.runAll();
        await this.historyTriggers?.sync();
        await this.runtimeRegistration.syncRuntime();
        await this.moduleRef.get(ContextCompressorAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(ConversationTitlerAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(MemoryManagerAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(ImprovementManagerAgentSeed, { strict: false }).runBootstrap();
        await this.moduleRef.get(SystemAgenciesSeed, { strict: false }).runBootstrap();
        // Deferred seeds can introduce native resources on an existing install.
        await this.orphanSeed.runBootstrap();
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
