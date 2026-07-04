import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { ApplyImprovementProposalUseCase } from '../../domain/use-cases/apply-improvement-proposal.use-case';
import { QueryImprovementProposalByIdUseCase } from '../../domain/use-cases/query-improvement-proposal-by-id.use-case';
import { QueryImprovementProposalsUseCase } from '../../domain/use-cases/query-improvement-proposals.use-case';
import { RejectImprovementProposalUseCase } from '../../domain/use-cases/reject-improvement-proposal.use-case';

const ProposalSchema = z.object({
  id: z.string(),
  targetType: z.nativeEnum(ImprovementTargetType),
  targetId: z.string().nullable(),
  targetName: z.string().nullable(),
  title: z.string(),
  rationale: z.string().nullable(),
  proposedChange: z.record(z.string(), z.unknown()).nullable(),
  validationPlan: z.string().nullable(),
  riskAssessment: z.string().nullable(),
  status: z.nativeEnum(ImprovementProposalStatus),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const QueryProposalsInput = z.object({
  status: z.nativeEnum(ImprovementProposalStatus).optional(),
  limit: z.number().optional(),
});

const ProposalIdInput = z.object({ id: z.string() });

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
  ) {}

  @Query({ input: QueryProposalsInput, output: z.array(ProposalSchema) })
  async queryProposals(@Input() input: z.infer<typeof QueryProposalsInput>) {
    return this.queryProposalsUseCase.execute(input);
  }

  @Query({ input: ProposalIdInput, output: ProposalSchema })
  async getProposal(@Input() input: z.infer<typeof ProposalIdInput>) {
    return this.queryByIdUseCase.execute(input.id);
  }

  @Mutation({ input: ProposalIdInput, output: ApplyProposalOutput })
  async applyProposal(@Input() input: z.infer<typeof ProposalIdInput>) {
    return this.applyProposalUseCase.execute(input.id);
  }

  @Mutation({ input: ProposalIdInput, output: ProposalSchema })
  async rejectProposal(@Input() input: z.infer<typeof ProposalIdInput>) {
    return this.rejectProposalUseCase.execute(input.id);
  }
}
