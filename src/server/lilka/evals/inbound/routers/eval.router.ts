import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { EvalRunStatus } from '@/server/shared/enums/evals/eval-run-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { EvalSignalSchema, LearningRuntimeStatusSchema } from '../../domain/eval-signal.types';
import { EvalCaseSchema, EvalSuiteSchema } from '../../domain/eval-suite.types';
import { EvalRunRepository } from '../../domain/repositories/eval-run.repository';
import { EvalTrialRepository } from '../../domain/repositories/eval-trial.repository';
import { DotAgentsEvalSuiteStoreService } from '../../domain/services/dotagents-eval-suite-store.service';
import { EvalCompensationService } from '../../domain/services/eval-compensation.service';
import { EvalRunnerService } from '../../domain/services/eval-runner.service';
import { EvalSignalService } from '../../domain/services/eval-signal.service';
import { PromoteTraceToEvalCaseService } from '../../domain/services/promote-trace-to-eval-case.service';
import { SkillProposalValidationService } from '../../domain/services/skill-proposal-validation.service';
import { ApplyEvalProposalUseCase } from '../../domain/use-cases/apply-eval-proposal.use-case';
import { CreateEvalProposalUseCase } from '../../domain/use-cases/create-eval-proposal.use-case';
import { QueryEvalProposalByIdUseCase } from '../../domain/use-cases/query-eval-proposal-by-id.use-case';
import { QueryEvalProposalsUseCase } from '../../domain/use-cases/query-eval-proposals.use-case';
import { RejectEvalProposalUseCase } from '../../domain/use-cases/reject-eval-proposal.use-case';

const ProposalSchema = z.object({
  id: z.string(),
  targetType: z.nativeEnum(EvalTargetType),
  targetId: z.string().nullable(),
  projectId: z.string().nullable(),
  targetName: z.string().nullable(),
  title: z.string(),
  rationale: z.string().nullable(),
  proposedChange: z.record(z.string(), z.unknown()).nullable(),
  validationPlan: z.string().nullable(),
  riskAssessment: z.string().nullable(),
  status: z.nativeEnum(EvalProposalStatus),
  source: z.string().nullable(),
  suiteSlug: z.string().nullable().optional(),
  latestEvalRunId: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const LoadedSuiteSchema = z.object({
  scope: z.enum(['project', 'user']),
  slug: z.string(),
  suiteDir: z.string(),
  fixturesDir: z.string(),
  suite: EvalSuiteSchema,
  cases: z.array(EvalCaseSchema),
  fixtureFiles: z.array(z.string()),
});

const EvalRunOutputSchema = z.object({
  id: z.string(),
  projectId: z.string().nullable(),
  suiteSlug: z.string(),
  suiteScope: z.enum(['project', 'user']),
  targetType: z.nativeEnum(EvalTargetType),
  targetId: z.string().nullable(),
  proposalId: z.string().nullable(),
  mode: z.nativeEnum(EvalRunMode),
  kind: z.enum(['capability', 'regression']),
  status: z.nativeEnum(EvalRunStatus),
  trialsPerCase: z.number(),
  isComparison: z.boolean(),
  summaryJson: z.record(z.string(), z.unknown()).nullable(),
  tokensIn: z.number(),
  tokensOut: z.number(),
  costUsd: z.number(),
  durationMs: z.number(),
  triggeredBy: z.string().nullable(),
  error: z.string().nullable(),
  startedAt: z.date().nullable(),
  finishedAt: z.date().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const EvalTrialOutputSchema = z.object({
  id: z.string(),
  runId: z.string(),
  caseId: z.string(),
  variant: z.enum(['baseline', 'candidate', 'without_skill', 'with_skill']),
  trialIndex: z.number(),
  status: z.nativeEnum(EvalRunStatus),
  passed: z.boolean(),
  score: z.number(),
  graderResultsJson: z.array(z.record(z.string(), z.unknown())).nullable(),
  humanOverrideJson: z.record(z.string(), z.unknown()).nullable(),
  outputText: z.string().nullable(),
  transcriptJson: z.array(z.record(z.string(), z.unknown())).nullable(),
  sandboxDiff: z.string().nullable(),
  traceId: z.string().nullable(),
  tokensIn: z.number(),
  tokensOut: z.number(),
  costUsd: z.number(),
  durationMs: z.number(),
  error: z.string().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const CombinedSignalSchema = z.object({
  id: z.string(),
  source: z.enum(['file', 'engine']),
  scope: z.enum(['project', 'user']),
  timestamp: z.string(),
  polarity: z.string(),
  axis: z.string(),
  summary: z.string(),
  filePath: z.string().optional(),
  state: z.string().optional(),
});

const QueryProposalsInput = z.object({
  expectedPrincipal: z.string().optional(),
  projectId: z.string().optional(),
  status: z.nativeEnum(EvalProposalStatus).optional(),
  limit: z.number().optional(),
});

const ProposalIdInput = z.object({ id: z.string(), expectedPrincipal: z.string().optional() });

const CreateProposalInput = z.object({
  targetType: z.nativeEnum(EvalTargetType),
  targetId: z.string().nullable().optional(),
  targetName: z.string().nullable().optional(),
  projectId: z.string().nullable().optional(),
  title: z.string().min(1).max(200),
  rationale: z.string().nullable().optional(),
  proposedChange: z.record(z.string(), z.unknown()).nullable().optional(),
  validationPlan: z.string().nullable().optional(),
  riskAssessment: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});

const ApplyProposalOutput = z.object({
  proposal: ProposalSchema,
  applyResult: z.object({
    targetType: z.nativeEnum(EvalTargetType),
    targetId: z.string().nullable(),
    summary: z.string(),
    details: z.record(z.string(), z.unknown()),
  }),
});

@Router()
export class EvalRouter {
  constructor(
    private readonly queryProposalsUseCase: QueryEvalProposalsUseCase,
    private readonly queryByIdUseCase: QueryEvalProposalByIdUseCase,
    private readonly applyProposalUseCase: ApplyEvalProposalUseCase,
    private readonly rejectProposalUseCase: RejectEvalProposalUseCase,
    private readonly createProposalUseCase: CreateEvalProposalUseCase,
    private readonly engineAccess: MemoryEngineAccessService,
    private readonly learningSignals: EvalSignalService,
    private readonly skillValidation: SkillProposalValidationService,
    private readonly compensation: EvalCompensationService,
    private readonly suiteStore: DotAgentsEvalSuiteStoreService,
    private readonly runner: EvalRunnerService,
    private readonly runRepo: EvalRunRepository,
    private readonly trialRepo: EvalTrialRepository,
    private readonly promoteTrace: PromoteTraceToEvalCaseService,
  ) {}

  @Mutation({
    input: z.object({
      projectId: z.string(),
      suiteSlug: z.string(),
      scope: z.enum(['project', 'user']).optional(),
      traceId: z.string().optional(),
      conversationId: z.string().optional(),
      taskId: z.string().optional(),
      caseId: z.string().optional(),
      title: z.string().optional(),
      targetType: z.nativeEnum(EvalTargetType).optional(),
      targetRef: z.string().optional(),
      promptOverride: z.string().optional(),
      expectedContains: z.string().optional(),
    }),
    output: z.object({ suite: LoadedSuiteSchema, evalCase: EvalCaseSchema }),
  })
  async promoteTraceToEvalCase(
    @Input()
    input: {
      projectId: string;
      suiteSlug: string;
      scope?: 'project' | 'user';
      traceId?: string;
      conversationId?: string;
      taskId?: string;
      caseId?: string;
      title?: string;
      targetType?: EvalTargetType;
      targetRef?: string;
      promptOverride?: string;
      expectedContains?: string;
    },
  ) {
    return this.promoteTrace.promote(input);
  }

  @Mutation({
    input: z.object({
      proposalId: z.string(),
      suiteSlug: z.string().optional(),
      modeOverride: z.nativeEnum(EvalRunMode).optional(),
    }),
    output: z.object({ run: EvalRunOutputSchema, trials: z.array(EvalTrialOutputSchema) }),
  })
  async runProposalComparison(@Input() input: { proposalId: string; suiteSlug?: string; modeOverride?: EvalRunMode }) {
    return this.runner.runProposalComparison(input.proposalId, {
      suiteSlug: input.suiteSlug,
      modeOverride: input.modeOverride,
    });
  }

  @Query({
    input: z.object({ projectId: z.string().nullable().optional(), scope: z.enum(['project', 'user', 'all']).optional() }),
    output: z.array(LoadedSuiteSchema),
  })
  async listSuites(@Input() input: { projectId?: string | null; scope?: 'project' | 'user' | 'all' }) {
    return this.suiteStore.listSuites(input);
  }

  @Query({
    input: z.object({ slug: z.string(), scope: z.enum(['project', 'user']).optional(), projectId: z.string().nullable().optional() }),
    output: LoadedSuiteSchema,
  })
  async readSuite(@Input() input: { slug: string; scope?: 'project' | 'user'; projectId?: string | null }) {
    return this.suiteStore.readSuite(input);
  }

  @Mutation({
    input: z.object({
      scope: z.enum(['project', 'user']),
      projectId: z.string().nullable().optional(),
      suite: EvalSuiteSchema,
      cases: z.array(EvalCaseSchema).optional(),
    }),
    output: LoadedSuiteSchema,
  })
  async saveSuite(
    @Input() input: {
      scope: 'project' | 'user';
      projectId?: string | null;
      suite: z.infer<typeof EvalSuiteSchema>;
      cases?: Array<z.infer<typeof EvalCaseSchema>>;
    },
  ) {
    return this.suiteStore.saveSuite(input);
  }

  @Mutation({
    input: z.object({
      scope: z.enum(['project', 'user']),
      projectId: z.string().nullable().optional(),
      suiteSlug: z.string(),
      evalCase: EvalCaseSchema,
    }),
    output: LoadedSuiteSchema,
  })
  async saveCase(@Input() input: { scope: 'project' | 'user'; projectId?: string | null; suiteSlug: string; evalCase: z.infer<typeof EvalCaseSchema> }) {
    return this.suiteStore.saveCase(input);
  }

  @Mutation({
    input: z.object({ scope: z.enum(['project', 'user']), projectId: z.string().nullable().optional(), slug: z.string() }),
    output: z.object({ deleted: z.boolean() }),
  })
  async deleteSuite(@Input() input: { scope: 'project' | 'user'; projectId?: string | null; slug: string }) {
    return this.suiteStore.deleteSuite(input);
  }

  @Mutation({
    input: z.object({
      suiteSlug: z.string(),
      scope: z.enum(['project', 'user']).optional(),
      projectId: z.string().nullable().optional(),
      proposalId: z.string().nullable().optional(),
      modeOverride: z.nativeEnum(EvalRunMode).optional(),
    }),
    output: z.object({ run: EvalRunOutputSchema, trials: z.array(EvalTrialOutputSchema) }),
  })
  async runSuite(
    @Input()
    input: { suiteSlug: string; scope?: 'project' | 'user'; projectId?: string | null; proposalId?: string | null; modeOverride?: EvalRunMode },
  ) {
    return this.runner.runSuite({ ...input, triggeredBy: 'manual' });
  }

  @Query({
    input: z.object({
      projectId: z.string().nullable().optional(),
      suiteSlug: z.string().optional(),
      proposalId: z.string().optional(),
      limit: z.number().optional(),
    }),
    output: z.array(EvalRunOutputSchema),
  })
  async listRuns(@Input() input: { projectId?: string | null; suiteSlug?: string; proposalId?: string; limit?: number }) {
    return this.runRepo.findAll(input);
  }

  @Query({
    input: z.object({ id: z.string() }),
    output: z.object({ run: EvalRunOutputSchema.nullable(), trials: z.array(EvalTrialOutputSchema) }),
  })
  async getRun(@Input() input: { id: string }) {
    const run = await this.runRepo.findById(input.id);
    const trials = run ? await this.trialRepo.findByRunId(run.id) : [];
    return { run, trials };
  }

  @Mutation({
    input: z.object({
      trialId: z.string(),
      passed: z.boolean(),
      note: z.string().nullable().optional(),
      expectedPrincipal: z.string().optional(),
    }),
    output: z.object({ trial: EvalTrialOutputSchema, run: EvalRunOutputSchema }),
  })
  async overrideTrialGrade(@Input() input: { trialId: string; passed: boolean; note?: string | null; expectedPrincipal?: string }) {
    const access = await this.engineAccess.resolve({
      scopeType: MemoryStoreScopeType.USER,
      ...(input.expectedPrincipal ? { expectedPrincipal: input.expectedPrincipal } : {}),
    });
    return this.runner.overrideTrialGrade(input.trialId, {
      passed: input.passed,
      note: input.note ?? null,
      reviewerPrincipalId: access.principalId ?? null,
    });
  }

  @Query({
    input: z.object({
      projectId: z.string().nullable().optional(),
      axis: z.string().optional(),
      polarity: z.string().optional(),
      limit: z.number().optional(),
    }),
    output: z.array(CombinedSignalSchema),
  })
  async listCombinedSignals(@Input() input: { projectId?: string | null; axis?: string; polarity?: string; limit?: number }) {
    return this.learningSignals.listCombinedSignals(input);
  }

  @Mutation({ input: ProposalIdInput, output: ProposalSchema })
  async deriveCompensatingProposal(@Input() input: z.infer<typeof ProposalIdInput>) {
    await this.assertPrincipal(input.expectedPrincipal);
    const result = await this.compensation.derive(input);
    await this.assertPrincipal(input.expectedPrincipal);
    return result;
  }

  @Query({
    input: z.object({ scopeType: z.nativeEnum(MemoryStoreScopeType), projectId: z.string().optional(), expectedPrincipal: z.string().optional() }),
    output: z.array(EvalSignalSchema),
  })
  async queryEvalSignals(@Input() input: { scopeType: MemoryStoreScopeType; projectId?: string; expectedPrincipal?: string }) {
    return this.learningSignals.list(input);
  }

  @Query({
    input: z.object({ scopeType: z.nativeEnum(MemoryStoreScopeType), projectId: z.string().optional(), expectedPrincipal: z.string().optional() }),
    output: LearningRuntimeStatusSchema,
  })
  queryEvalRuntimeStatus(@Input() input: { scopeType: MemoryStoreScopeType; projectId?: string; expectedPrincipal?: string }) {
    return this.learningSignals.status(input);
  }

  @Mutation({
    input: z.object({
      scopeType: z.nativeEnum(MemoryStoreScopeType),
      projectId: z.string().optional(),
      expectedPrincipal: z.string().optional(),
      id: z.string().uuid(),
      expectedState: EvalSignalSchema.shape.state,
      resolution: z.enum(['retry', 'dismiss']),
    }),
    output: EvalSignalSchema,
  })
  async resolveEvalSignal(
    @Input() input: {
      scopeType: MemoryStoreScopeType;
      projectId?: string;
      expectedPrincipal?: string;
      id: string;
      expectedState: z.infer<typeof EvalSignalSchema>['state'];
      resolution: 'retry' | 'dismiss';
    },
  ) {
    return this.learningSignals.resolve(input);
  }

  @Mutation({
    input: ProposalIdInput,
    output: z.object({
      passed: z.boolean(),
      packageDigest: z.string(),
      scripts: z.array(z.object({ name: z.string(), passed: z.boolean(), reason: z.string().optional() })),
    }),
  })
  async validateSkillProposal(@Input() input: z.infer<typeof ProposalIdInput>) {
    await this.assertPrincipal(input.expectedPrincipal);
    return this.skillValidation.validate(input);
  }

  @Query({ input: QueryProposalsInput, output: z.array(ProposalSchema) })
  async queryProposals(@Input() input: z.infer<typeof QueryProposalsInput>) {
    await this.assertPrincipal(input.expectedPrincipal);
    const rows = await this.queryProposalsUseCase.execute(input);
    await this.assertPrincipal(input.expectedPrincipal);
    return input.projectId
      ? rows.filter((row) => row.projectId === input.projectId || (row.targetType === EvalTargetType.MEMORY_ENGINE && !row.projectId))
      : rows;
  }

  @Query({ input: ProposalIdInput, output: ProposalSchema })
  async getProposal(@Input() input: z.infer<typeof ProposalIdInput>) {
    await this.assertPrincipal(input.expectedPrincipal);
    const result = await this.queryByIdUseCase.execute(input.id);
    await this.assertPrincipal(input.expectedPrincipal);
    return result;
  }

  @Mutation({ input: CreateProposalInput, output: ProposalSchema })
  async createProposal(@Input() input: z.infer<typeof CreateProposalInput>) {
    return this.createProposalUseCase.execute({
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      targetName: input.targetName ?? null,
      projectId: input.projectId ?? null,
      title: input.title,
      rationale: input.rationale ?? null,
      proposedChange: input.proposedChange ?? null,
      validationPlan: input.validationPlan ?? null,
      riskAssessment: input.riskAssessment ?? null,
      metadata: input.metadata ?? null,
      source: 'human',
    });
  }

  @Mutation({ input: ProposalIdInput, output: ApplyProposalOutput })
  async applyProposal(@Input() input: z.infer<typeof ProposalIdInput>) {
    await this.assertPrincipal(input.expectedPrincipal);
    return this.applyProposalUseCase.execute(input.id);
  }

  private async assertPrincipal(expectedPrincipal?: string) {
    await this.engineAccess.resolve({ scopeType: MemoryStoreScopeType.USER, ...(expectedPrincipal ? { expectedPrincipal } : {}) });
  }

  @Mutation({ input: ProposalIdInput, output: ProposalSchema })
  async rejectProposal(@Input() input: z.infer<typeof ProposalIdInput>) {
    await this.assertPrincipal(input.expectedPrincipal);
    return this.rejectProposalUseCase.execute(input.id);
  }
}
