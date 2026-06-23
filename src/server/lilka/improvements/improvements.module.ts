import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { AgencyCoreModule } from '../agencies/agencies-core.module';
import { AgencyRepository } from '../agencies/domain/repositories/agency.repository';
import { AgentsModule } from '../agents/agents.module';
import { AgentEntity } from '../agents/domain/entities/agent.entity';
import { ConversationEntity } from '../conversations/domain/entities/conversation.entity';
import { MemoriesModule } from '../memories/memories.module';
import { MessageEntity } from '../messages/domain/entities/message.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { SkillsModule } from '../skills/skills.module';
import { StepsModule } from '../steps/steps.module';
import { TaskEntity } from '../tasks/domain/entities/task.entity';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { AgencyUpdateContract } from './domain/contracts/agency-update.contract';
import { EvaluatorContextContract } from './domain/contracts/evaluator-context.contract';
import {
  AgencyImprovementTargetContract,
  AgentImprovementTargetContract,
  SkillFileImprovementTargetContract,
  SkillImprovementTargetContract,
} from './domain/contracts/improvement-targets.contract';
import { SelfImprovementAgentContract } from './domain/contracts/self-improvement-agent.contract';
import { SignalEvaluationAiContract, SignalEvaluationConfigContract } from './domain/contracts/signal-evaluation-ai.contract';
import { SignalEvaluationToolSetContract } from './domain/contracts/signal-evaluation-tool-set.contract';
import { ImprovementPolicyEntity } from './domain/entities/improvement-policy.entity';
import { ImprovementProposalEntity } from './domain/entities/improvement-proposal.entity';
import { ImprovementRevisionEntity } from './domain/entities/improvement-revision.entity';
import { ImprovementSignalEntity } from './domain/entities/improvement-signal.entity';
import { ImprovementRepository } from './domain/repositories/improvement.repository';
import { ImprovementApplicationService } from './domain/services/improvement-application.service';
import { SignalEvaluatorService } from './domain/services/signal-evaluator.service';
import { ApplyImprovementProposalUseCase } from './domain/use-cases/apply-improvement-proposal.use-case';
import { CreateImprovementProposalUseCase } from './domain/use-cases/create-improvement-proposal.use-case';
import { CreateImprovementSignalUseCase } from './domain/use-cases/create-improvement-signal.use-case';
import { QueryImprovementPoliciesUseCase } from './domain/use-cases/query-improvement-policies.use-case';
import { QueryImprovementProposalsUseCase } from './domain/use-cases/query-improvement-proposals.use-case';
import { QueryImprovementRevisionsUseCase } from './domain/use-cases/query-improvement-revisions.use-case';
import { QueryImprovementSignalsUseCase } from './domain/use-cases/query-improvement-signals.use-case';
import { RejectImprovementProposalUseCase } from './domain/use-cases/reject-improvement-proposal.use-case';
import { UpdateImprovementPolicyUseCase } from './domain/use-cases/update-improvement-policy.use-case';
import { ImprovementRouter } from './inbound/routers/improvement.router';
import { AgencyImprovementTargetAdapter } from './outbound/adapters/agency-improvement-target.adapter';
import { AgentImprovementTargetAdapter } from './outbound/adapters/agent-improvement-target.adapter';
import { EvaluatorContextAdapter } from './outbound/adapters/evaluator-context.adapter';
import { SelfImprovementAgentAdapter } from './outbound/adapters/self-improvement-agent.adapter';
import { SelfImprovementSignalEvaluationConfigAdapter } from './outbound/adapters/self-improvement-signal-evaluation-config.adapter';
import { SignalEvaluationAiAdapter } from './outbound/adapters/signal-evaluation-ai.adapter';
import { SignalEvaluationToolSetAdapter } from './outbound/adapters/signal-evaluation-tool-set.adapter';
import { SkillFileImprovementTargetAdapter } from './outbound/adapters/skill-file-improvement-target.adapter';
import { SkillImprovementTargetAdapter } from './outbound/adapters/skill-improvement-target.adapter';
import { SelfImprovementAgentSeed } from './outbound/seed/self-improvement-agent.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ImprovementPolicyEntity,
      ImprovementSignalEntity,
      ImprovementProposalEntity,
      ImprovementRevisionEntity,
      MessageEntity,
      ConversationEntity,
      TaskEntity,
      AgentEntity,
    ]),
    AgentsModule,
    AgencyCoreModule,
    NotificationsModule,
    SkillsModule,
    StepsModule,
    MemoriesModule,
    UserSettingsModule,
  ],
  providers: [
    ImprovementRouter,
    ImprovementRepository,
    ImprovementApplicationService,
    QueryImprovementPoliciesUseCase,
    UpdateImprovementPolicyUseCase,
    CreateImprovementSignalUseCase,
    QueryImprovementSignalsUseCase,
    CreateImprovementProposalUseCase,
    QueryImprovementProposalsUseCase,
    ApplyImprovementProposalUseCase,
    RejectImprovementProposalUseCase,
    QueryImprovementRevisionsUseCase,
    // Evaluator infrastructure
    AiPort,
    CustomOpenAiCompatibleProviderFactory,
    SignalEvaluatorService,
    SelfImprovementAgentSeed,
    { provide: EvaluatorContextContract, useClass: EvaluatorContextAdapter },
    { provide: AgencyUpdateContract, useExisting: AgencyRepository },
    { provide: AgentImprovementTargetContract, useClass: AgentImprovementTargetAdapter },
    { provide: AgencyImprovementTargetContract, useClass: AgencyImprovementTargetAdapter },
    { provide: SkillImprovementTargetContract, useClass: SkillImprovementTargetAdapter },
    { provide: SkillFileImprovementTargetContract, useClass: SkillFileImprovementTargetAdapter },
    { provide: SelfImprovementAgentContract, useClass: SelfImprovementAgentAdapter },
    { provide: SignalEvaluationConfigContract, useClass: SelfImprovementSignalEvaluationConfigAdapter },
    { provide: SignalEvaluationAiContract, useClass: SignalEvaluationAiAdapter },
    { provide: SignalEvaluationToolSetContract, useClass: SignalEvaluationToolSetAdapter },
  ],
  exports: [CreateImprovementSignalUseCase, SignalEvaluatorService],
})
export class ImprovementsModule {}
