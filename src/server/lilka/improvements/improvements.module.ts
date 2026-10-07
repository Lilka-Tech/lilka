import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { IMPROVEMENT_PROPOSAL_CREATOR } from '@/server/lilka/improvements/domain/contracts/improvement-proposal-creator.port';
import { LEARNING_SIGNAL_EXECUTOR } from '@/server/lilka/improvements/domain/contracts/learning-signal-executor.port';
import { MemoriesModule } from '@/server/lilka/memories/memories.module';
import { ModelEnginesModule } from '@/server/lilka/models/model-engines.module';
import { NotificationsModule } from '@/server/lilka/notifications/notifications.module';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { ToolCallPermissionsModule } from '@/server/lilka/tool-call-permissions/tool-call-permissions.module';
import { ImprovementProposalEntity } from './domain/entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from './domain/repositories/improvement-proposal.repository';
import { ImprovementApprovalPolicyService } from './domain/services/improvement-approval-policy.service';
import { ImprovementCompensationService } from './domain/services/improvement-compensation.service';
import { ImprovementProjectScopeService } from './domain/services/improvement-project-scope.service';
import { ImprovementProposalApplierService } from './domain/services/improvement-proposal-applier.service';
import { LearningAgencyGraphService } from './domain/services/learning-agency-graph.service';
import { LearningEngineSuggestionService } from './domain/services/learning-engine-suggestion.service';
import { LearningSignalService } from './domain/services/learning-signal.service';
import { MemoryEngineEvolutionService } from './domain/services/memory-engine-evolution.service';
import { MemoryEngineIsolatedEvaluatorService } from './domain/services/memory-engine-isolated-evaluator.service';
import { MemoryEngineProposalAuthorityService } from './domain/services/memory-engine-proposal-authority.service';
import { MemoryProposalTargetService } from './domain/services/memory-proposal-target.service';
import { SkillProposalValidationService } from './domain/services/skill-proposal-validation.service';
import { ApplyImprovementProposalUseCase } from './domain/use-cases/apply-improvement-proposal.use-case';
import { CreateImprovementProposalUseCase } from './domain/use-cases/create-improvement-proposal.use-case';
import { QueryImprovementProposalByIdUseCase } from './domain/use-cases/query-improvement-proposal-by-id.use-case';
import { QueryImprovementProposalsUseCase } from './domain/use-cases/query-improvement-proposals.use-case';
import { RejectImprovementProposalUseCase } from './domain/use-cases/reject-improvement-proposal.use-case';
import { ImprovementRouter } from './inbound/routers/improvement.router';
import { ImprovementProposalSourceMigrationSeed } from './outbound/seed/improvement-proposal-source-migration.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([ImprovementProposalEntity]),
    NotificationsModule,
    MemoriesModule,
    ModelEnginesModule,
    AgentsModule,
    SkillsModule,
    AgencyModule,
    StepsModule,
    ToolCallPermissionsModule,
    ProjectsModule,
  ],
  providers: [
    ImprovementCompensationService,
    SkillProposalValidationService,
    LearningSignalService,
    { provide: LEARNING_SIGNAL_EXECUTOR, useExisting: LearningSignalService },
    LearningEngineSuggestionService,
    LearningAgencyGraphService,
    ImprovementRouter,
    MemoryEngineEvolutionService,
    MemoryEngineIsolatedEvaluatorService,
    MemoryEngineProposalAuthorityService,
    ImprovementProposalSourceMigrationSeed,
    ImprovementProposalRepository,
    ImprovementApprovalPolicyService,
    ImprovementProjectScopeService,
    ImprovementProposalApplierService,
    MemoryProposalTargetService,
    CreateImprovementProposalUseCase,
    { provide: IMPROVEMENT_PROPOSAL_CREATOR, useExisting: CreateImprovementProposalUseCase },
    QueryImprovementProposalsUseCase,
    QueryImprovementProposalByIdUseCase,
    ApplyImprovementProposalUseCase,
    RejectImprovementProposalUseCase,
  ],
  exports: [
    LEARNING_SIGNAL_EXECUTOR,
    IMPROVEMENT_PROPOSAL_CREATOR,
    LearningSignalService,
    MemoryEngineEvolutionService,
    CreateImprovementProposalUseCase,
    ApplyImprovementProposalUseCase,
    MemoryProposalTargetService,
  ],
})
export class ImprovementsModule {}
