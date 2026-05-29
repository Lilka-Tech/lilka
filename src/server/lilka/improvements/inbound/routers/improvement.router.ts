import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { UUID } from '@/server/shared/types/uuid';
import { ApplyImprovementProposalUseCase } from '../../domain/use-cases/apply-improvement-proposal.use-case';
import { CreateImprovementProposalUseCase } from '../../domain/use-cases/create-improvement-proposal.use-case';
import { CreateImprovementSignalUseCase } from '../../domain/use-cases/create-improvement-signal.use-case';
import { QueryImprovementPoliciesUseCase } from '../../domain/use-cases/query-improvement-policies.use-case';
import { QueryImprovementProposalsUseCase } from '../../domain/use-cases/query-improvement-proposals.use-case';
import { QueryImprovementRevisionsUseCase } from '../../domain/use-cases/query-improvement-revisions.use-case';
import { QueryImprovementSignalsUseCase } from '../../domain/use-cases/query-improvement-signals.use-case';
import { RejectImprovementProposalUseCase } from '../../domain/use-cases/reject-improvement-proposal.use-case';
import { UpdateImprovementPolicyUseCase } from '../../domain/use-cases/update-improvement-policy.use-case';
import {
  type CreateImprovementProposalInput,
  CreateImprovementProposalSchema,
  type CreateImprovementSignalInput,
  CreateImprovementSignalSchema,
  ImprovementPolicyListResponseSchema,
  ImprovementPolicyResponseSchema,
  ImprovementProposalListResponseSchema,
  ImprovementProposalResponseSchema,
  ImprovementRevisionListResponseSchema,
  ImprovementSignalListResponseSchema,
  ImprovementSignalResponseSchema,
  type ProposalIdInput,
  ProposalIdSchema,
  type QueryImprovementPoliciesInput,
  QueryImprovementPoliciesSchema,
  type QueryImprovementProposalsInput,
  QueryImprovementProposalsSchema,
  type QueryImprovementRevisionsInput,
  QueryImprovementRevisionsSchema,
  type QueryImprovementSignalsInput,
  QueryImprovementSignalsSchema,
  toPolicyResponse,
  toProposalResponse,
  toRevisionResponse,
  toSignalResponse,
  type UpdateImprovementPolicyInput,
  UpdateImprovementPolicySchema,
} from '../dtos/improvement.dto';

@Router()
export class ImprovementRouter {
  constructor(
    @InjectPinoLogger(ImprovementRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryPoliciesUseCase: QueryImprovementPoliciesUseCase,
    private readonly updatePolicyUseCase: UpdateImprovementPolicyUseCase,
    private readonly createSignalUseCase: CreateImprovementSignalUseCase,
    private readonly querySignalsUseCase: QueryImprovementSignalsUseCase,
    private readonly createProposalUseCase: CreateImprovementProposalUseCase,
    private readonly queryProposalsUseCase: QueryImprovementProposalsUseCase,
    private readonly applyProposalUseCase: ApplyImprovementProposalUseCase,
    private readonly rejectProposalUseCase: RejectImprovementProposalUseCase,
    private readonly queryRevisionsUseCase: QueryImprovementRevisionsUseCase,
  ) {}

  @Query({ input: QueryImprovementPoliciesSchema, output: ImprovementPolicyListResponseSchema })
  async queryPolicies(@Input() input?: QueryImprovementPoliciesInput) {
    const policies = await this.queryPoliciesUseCase.execute(input as never);
    return policies.map((policy) => toPolicyResponse(policy));
  }

  @Mutation({ input: UpdateImprovementPolicySchema, output: ImprovementPolicyResponseSchema })
  async updatePolicy(@Input() input: UpdateImprovementPolicyInput) {
    this.logger.info(`Updating improvement policy ${JSON.stringify({ scopeType: input.scopeType, scopeId: input.scopeId })}`);
    return toPolicyResponse(await this.updatePolicyUseCase.execute(input as never));
  }

  @Mutation({ input: CreateImprovementSignalSchema, output: ImprovementSignalResponseSchema })
  async createSignal(@Input() input: CreateImprovementSignalInput) {
    this.logger.info(`Creating improvement signal ${JSON.stringify({ type: input.type, scopeType: input.scopeType })}`);
    return toSignalResponse(await this.createSignalUseCase.execute(input as never));
  }

  @Query({ input: QueryImprovementSignalsSchema, output: ImprovementSignalListResponseSchema })
  async querySignals(@Input() input?: QueryImprovementSignalsInput) {
    const signals = await this.querySignalsUseCase.execute(input as never);
    return signals.map((signal) => toSignalResponse(signal));
  }

  @Mutation({ input: CreateImprovementProposalSchema, output: ImprovementProposalResponseSchema })
  async createProposal(@Input() input: CreateImprovementProposalInput) {
    this.logger.info(`Creating improvement proposal ${JSON.stringify({ targetType: input.targetType, scopeType: input.scopeType })}`);
    return toProposalResponse(await this.createProposalUseCase.execute(input as never));
  }

  @Query({ input: QueryImprovementProposalsSchema, output: ImprovementProposalListResponseSchema })
  async queryProposals(@Input() input?: QueryImprovementProposalsInput) {
    const proposals = await this.queryProposalsUseCase.execute(input as never);
    return proposals.map((proposal) => toProposalResponse(proposal));
  }

  @Mutation({ input: ProposalIdSchema, output: ImprovementProposalResponseSchema })
  async applyProposal(@Input() input: ProposalIdInput) {
    return toProposalResponse(await this.applyProposalUseCase.execute(input.id as UUID));
  }

  @Mutation({ input: ProposalIdSchema, output: ImprovementProposalResponseSchema })
  async rejectProposal(@Input() input: ProposalIdInput) {
    return toProposalResponse(await this.rejectProposalUseCase.execute(input.id as UUID));
  }

  @Query({ input: QueryImprovementRevisionsSchema, output: ImprovementRevisionListResponseSchema })
  async queryRevisions(@Input() input?: QueryImprovementRevisionsInput) {
    const revisions = await this.queryRevisionsUseCase.execute(input as never);
    return revisions.map((revision) => toRevisionResponse(revision));
  }
}
