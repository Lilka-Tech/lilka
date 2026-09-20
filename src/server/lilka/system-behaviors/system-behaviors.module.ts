import { forwardRef, Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { McpsModule } from '@/server/lilka/mcps/mcps.module';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SchedulerModule } from '@/server/lilka/scheduler/scheduler.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { ActivityMessageService } from './application/services/activity-message.service';
import { AgentsMdReaderService } from './application/services/agents-md-reader.service';
import { BehaviorAgencyRunnerService } from './application/services/behavior-agency-runner.service';
import { BehaviorBindingService } from './application/services/behavior-binding.service';
import { BehaviorHookService } from './application/services/behavior-hook.service';
import { BehaviorHookCronService } from './application/services/behavior-hook-cron.service';
import { HookCommandExecutorService } from './application/services/hook-command-executor.service';
import { LifecycleHookCoalescer } from './application/services/lifecycle-hook-coalescer.service';
import { LifecycleHookDispatcher } from './application/services/lifecycle-hook-dispatcher.service';
import { LifecycleHookEmitter } from './application/services/lifecycle-hook-emitter.service';
import { LifecycleHookExecutorService } from './application/services/lifecycle-hook-executor.service';
import { PreContextInjectionService } from './application/services/pre-context-injection.service';
import { ProjectRuntimeContextPolicyService } from './application/services/project-runtime-context-policy.service';
import { SessionContextService } from './application/services/session-context.service';
import { BehaviorHookBindingEntity } from './domain/entities/behavior-hook-binding.entity';
import { SystemBehaviorSettingEntity } from './domain/entities/system-behavior-setting.entity';
import { SystemBehaviorRouter } from './inbound/routers/system-behavior.router';
import { SystemBehaviorMigrationSeed } from './outbound/seed/system-behavior-migration.seed';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      SystemBehaviorSettingEntity,
      BehaviorHookBindingEntity,
      TriggerEntity,
      AgencyEntity,
      AgentEntity,
      McpEntity,
      ConversationEntity,
      ProjectEntity,
      DecisionModelEntity,
    ]),
    forwardRef(() => StepsModule),
    forwardRef(() => MessagesModule),
    McpsModule,
    SchedulerModule,
  ],
  providers: [
    AiPort,
    CustomOpenAiCompatibleProviderFactory,
    ActivityMessageService,
    SystemBehaviorMigrationSeed,
    SystemBehaviorService,
    ProjectRuntimeContextPolicyService,
    BehaviorBindingService,
    BehaviorHookService,
    BehaviorHookCronService,
    LifecycleHookCoalescer,
    LifecycleHookDispatcher,
    LifecycleHookEmitter,
    BehaviorAgencyRunnerService,
    HookCommandExecutorService,
    AgentsMdReaderService,
    PortableRootResolver,
    PortableFilesystem,
    SessionContextService,
    PreContextInjectionService,
    LifecycleHookExecutorService,
    SystemBehaviorRouter,
  ],
  exports: [
    SystemBehaviorService,
    ProjectRuntimeContextPolicyService,
    SystemBehaviorMigrationSeed,
    BehaviorBindingService,
    LifecycleHookDispatcher,
    LifecycleHookEmitter,
    BehaviorHookService,
    BehaviorHookCronService,
    SessionContextService,
    PreContextInjectionService,
  ],
})
export class SystemBehaviorsModule {}
