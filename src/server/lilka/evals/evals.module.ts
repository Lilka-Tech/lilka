import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { AgentCapabilitiesModule } from '@/server/lilka/agents/capabilities/agent-capabilities.module';
import { EVAL_PROPOSAL_CREATOR } from '@/server/lilka/evals/domain/contracts/eval-proposal-creator.port';
import { EVAL_SIGNAL_EXECUTOR } from '@/server/lilka/evals/domain/contracts/eval-signal-executor.port';
import { MemoriesModule } from '@/server/lilka/memories/memories.module';
import { ModelEnginesModule } from '@/server/lilka/models/model-engines.module';
import { NotificationsModule } from '@/server/lilka/notifications/notifications.module';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { EvalTriggerDispatchContract } from '@/server/lilka/triggers/domain/contracts/eval-trigger-dispatch.contract';
import { EvalProposalEntity } from './domain/entities/eval-proposal.entity';
import { EvalRunEntity } from './domain/entities/eval-run.entity';
import { EvalTrialEntity } from './domain/entities/eval-trial.entity';
import { EvalProposalRepository } from './domain/repositories/eval-proposal.repository';
import { EvalRunRepository } from './domain/repositories/eval-run.repository';
import { EvalTrialRepository } from './domain/repositories/eval-trial.repository';
import { DotAgentsEvalSuiteStoreService } from './domain/services/dotagents-eval-suite-store.service';
import { EvalAgencyGraphService } from './domain/services/eval-agency-graph.service';
import { EvalApprovalPolicyService } from './domain/services/eval-approval-policy.service';
import { EvalCompensationService } from './domain/services/eval-compensation.service';
import { EvalEngineSuggestionService } from './domain/services/eval-engine-suggestion.service';
import { EvalGraderService } from './domain/services/eval-grader.service';
import { EvalProjectScopeService } from './domain/services/eval-project-scope.service';
import { EvalProposalApplierService } from './domain/services/eval-proposal-applier.service';
import { EVAL_SANDBOX_EXECUTOR, EvalRunnerService } from './domain/services/eval-runner.service';
import { EvalSandboxEnvironmentService } from './domain/services/eval-sandbox-environment.service';
import { EvalSandboxReaperService } from './domain/services/eval-sandbox-reaper.service';
import { EvalSandboxRunnerService } from './domain/services/eval-sandbox-runner.service';
import { EvalSignalService } from './domain/services/eval-signal.service';
import { MemoryEngineEvolutionService } from './domain/services/memory-engine-evolution.service';
import { MemoryEngineIsolatedEvaluatorService } from './domain/services/memory-engine-isolated-evaluator.service';
import { MemoryEngineProposalAuthorityService } from './domain/services/memory-engine-proposal-authority.service';
import { MemoryProposalTargetService } from './domain/services/memory-proposal-target.service';
import { PromoteTraceToEvalCaseService } from './domain/services/promote-trace-to-eval-case.service';
import { SkillProposalValidationService } from './domain/services/skill-proposal-validation.service';
import { ApplyEvalProposalUseCase } from './domain/use-cases/apply-eval-proposal.use-case';
import { CreateEvalProposalUseCase } from './domain/use-cases/create-eval-proposal.use-case';
import { QueryEvalProposalByIdUseCase } from './domain/use-cases/query-eval-proposal-by-id.use-case';
import { QueryEvalProposalsUseCase } from './domain/use-cases/query-eval-proposals.use-case';
import { RejectEvalProposalUseCase } from './domain/use-cases/reject-eval-proposal.use-case';
import { EvalRouter } from './inbound/routers/eval.router';
import { EvalTriggerDispatchAdapter } from './outbound/adapters/eval-trigger-dispatch.adapter';

@Module({
  imports: [
    TypeOrmModule.forFeature([EvalProposalEntity, EvalRunEntity, EvalTrialEntity]),
    NotificationsModule,
    MemoriesModule,
    ModelEnginesModule,
    AgentsModule,
    SkillsModule,
    AgencyModule,
    StepsModule,
    AgentCapabilitiesModule,
    ProjectsModule,
  ],
  providers: [
    EvalCompensationService,
    SkillProposalValidationService,
    EvalSignalService,
    DotAgentsEvalSuiteStoreService,
    EvalGraderService,
    EvalRunnerService,
    PromoteTraceToEvalCaseService,
    EvalSandboxEnvironmentService,
    EvalSandboxRunnerService,
    { provide: EVAL_SANDBOX_EXECUTOR, useExisting: EvalSandboxRunnerService },
    EvalSandboxReaperService,
    EvalTriggerDispatchAdapter,
    { provide: EvalTriggerDispatchContract, useExisting: EvalTriggerDispatchAdapter },
    EvalRunRepository,
    EvalTrialRepository,
    { provide: EVAL_SIGNAL_EXECUTOR, useExisting: EvalSignalService },
    EvalEngineSuggestionService,
    EvalAgencyGraphService,
    EvalRouter,
    MemoryEngineEvolutionService,
    MemoryEngineIsolatedEvaluatorService,
    MemoryEngineProposalAuthorityService,
    EvalProposalRepository,
    EvalApprovalPolicyService,
    EvalProjectScopeService,
    EvalProposalApplierService,
    MemoryProposalTargetService,
    CreateEvalProposalUseCase,
    { provide: EVAL_PROPOSAL_CREATOR, useExisting: CreateEvalProposalUseCase },
    QueryEvalProposalsUseCase,
    QueryEvalProposalByIdUseCase,
    ApplyEvalProposalUseCase,
    RejectEvalProposalUseCase,
  ],
  exports: [
    EVAL_SIGNAL_EXECUTOR,
    EVAL_PROPOSAL_CREATOR,
    EvalSignalService,
    DotAgentsEvalSuiteStoreService,
    EvalRunnerService,
    PromoteTraceToEvalCaseService,
    MemoryEngineEvolutionService,
    CreateEvalProposalUseCase,
    ApplyEvalProposalUseCase,
    MemoryProposalTargetService,
  ],
})
export class EvalsModule {}
