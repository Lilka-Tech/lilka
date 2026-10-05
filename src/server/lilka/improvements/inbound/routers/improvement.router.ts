import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { ApplyImprovementProposalUseCase } from '../../domain/use-cases/apply-improvement-proposal.use-case';
import { CreateImprovementProposalUseCase } from '../../domain/use-cases/create-improvement-proposal.use-case';
import { QueryImprovementProposalByIdUseCase } from '../../domain/use-cases/query-improvement-proposal-by-id.use-case';
import { QueryImprovementProposalsUseCase } from '../../domain/use-cases/query-improvement-proposals.use-case';
import { RejectImprovementProposalUseCase } from '../../domain/use-cases/reject-improvement-proposal.use-case';

const ProposalSchema = z.object({
  id: z.string(),
  targetType: z.nativeEnum(ImprovementTargetType),
  targetId: z.string().nullable(),
  projectId: z.string().nullable(),
  targetName: z.string().nullable(),
  title: z.string(),
  rationale: z.string().nullable(),
  proposedChange: z.record(z.string(), z.unknown()).nullable(),
  validationPlan: z.string().nullable(),
  riskAssessment: z.string().nullable(),
  status: z.nativeEnum(ImprovementProposalStatus),
  source: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const QueryProposalsInput = z.object({
  expectedPrincipal: z.string().optional(),
  projectId: z.string().optional(),
  status: z.nativeEnum(ImprovementProposalStatus).optional(),
  limit: z.number().optional(),
});

const ProposalIdInput = z.object({ id: z.string(), expectedPrincipal: z.string().optional() });

const CreateProposalInput = z.object({
  targetType: z.nativeEnum(ImprovementTargetType),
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
    targetType: z.nativeEnum(ImprovementTargetType),
    targetId: z.string().nullable(),
    summary: z.string(),
    details: z.record(z.string(), z.unknown()),
  }),
});

@Router()
export class ImprovementRouter {
  constructor(
    private readonly queryProposalsUseCase: QueryImprovementProposalsUseCase,
    private readonly queryByIdUseCase: QueryImprovementProposalByIdUseCase,
    private readonly applyProposalUseCase: ApplyImprovementProposalUseCase,
    private readonly rejectProposalUseCase: RejectImprovementProposalUseCase,
    private readonly createProposalUseCase: CreateImprovementProposalUseCase,
    private readonly engineAccess: MemoryEngineAccessService,
  ) {}

  @Query({ input: QueryProposalsInput, output: z.array(ProposalSchema) })
  async queryProposals(@Input() input: z.infer<typeof QueryProposalsInput>) {
    await this.assertPrincipal(input.expectedPrincipal);
    const rows = await this.queryProposalsUseCase.execute(input);
    await this.assertPrincipal(input.expectedPrincipal);
    return input.projectId
      ? rows.filter((row) => row.projectId === input.projectId || (row.targetType === ImprovementTargetType.MEMORY_ENGINE && !row.projectId))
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
