import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { AgentsModule } from '../agents/agents.module';
import { ConversationEntity } from '../conversations/domain/entities/conversation.entity';
import { MemoriesModule } from '../memories/memories.module';
import { MessageEntity } from '../messages/domain/entities/message.entity';
import { SkillsModule } from '../skills/skills.module';
import { EvaluatorContextContract } from './domain/contracts/evaluator-context.contract';
import { ImprovementPolicyEntity } from './domain/entities/improvement-policy.entity';
import { ImprovementProposalEntity } from './domain/entities/improvement-proposal.entity';
import { ImprovementRevisionEntity } from './domain/entities/improvement-revision.entity';
import { ImprovementSignalEntity } from './domain/entities/improvement-signal.entity';
import { ImprovementRepository } from './domain/repositories/improvement.repository';
import { EvaluatorToolSetService } from './domain/services/evaluator-tool-set.service';
import { ImprovementApplicationService } from './domain/services/improvement-application.service';
import { ImprovementSchedulerService } from './domain/services/improvement-scheduler.service';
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
import { EvaluatorContextAdapter } from './outbound/adapters/evaluator-context.adapter';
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
    ]),
    AgentsModule,
    SkillsModule,
    MemoriesModule,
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
    EvaluatorToolSetService,
    SignalEvaluatorService,
    ImprovementSchedulerService,
    SelfImprovementAgentSeed,
    { provide: EvaluatorContextContract, useClass: EvaluatorContextAdapter },
  ],
  exports: [CreateImprovementSignalUseCase, CreateImprovementProposalUseCase, QueryImprovementPoliciesUseCase, SignalEvaluatorService],
})
export class ImprovementsModule {}
