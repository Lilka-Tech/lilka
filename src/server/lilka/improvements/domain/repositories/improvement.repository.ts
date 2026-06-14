import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, Repository } from 'typeorm';
import { ImprovementPolicyMode } from '@/server/shared/enums/improvements/improvement-policy-mode.enum';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ImprovementPolicyEntity } from '../entities/improvement-policy.entity';
import { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementRevisionEntity } from '../entities/improvement-revision.entity';
import { ImprovementSignalEntity } from '../entities/improvement-signal.entity';

export type ImprovementScope = { scopeType: MemoryScopeType; scopeId?: UUID | null };
export type ImprovementPolicyScope = ImprovementScope & { targetType?: ImprovementTargetType };

@Injectable()
export class ImprovementRepository {
  constructor(
    @InjectRepository(ImprovementPolicyEntity)
    private readonly policyRepo: Repository<ImprovementPolicyEntity>,
    @InjectRepository(ImprovementSignalEntity)
    private readonly signalRepo: Repository<ImprovementSignalEntity>,
    @InjectRepository(ImprovementProposalEntity)
    private readonly proposalRepo: Repository<ImprovementProposalEntity>,
    @InjectRepository(ImprovementRevisionEntity)
    private readonly revisionRepo: Repository<ImprovementRevisionEntity>,
  ) {}

  queryPolicies(input?: Partial<ImprovementPolicyScope>): Promise<ImprovementPolicyEntity[]> {
    return this.policyRepo.find({
      where: {
        ...(input?.scopeType ? { scopeType: input.scopeType } : {}),
        ...(input?.scopeId !== undefined ? { scopeId: input.scopeId ?? null } : {}),
        ...(input?.targetType ? { targetType: input.targetType } : {}),
      } as FindOptionsWhere<ImprovementPolicyEntity>,
      order: { updatedAt: 'DESC' },
    });
  }

  async resolvePolicy(scope: ImprovementPolicyScope): Promise<ImprovementPolicyEntity> {
    const targetType = scope.targetType ?? ImprovementTargetType.AGENT_PROMPT;
    const scoped = await this.policyRepo.findOne({
      where: { scopeType: scope.scopeType, scopeId: scope.scopeId ?? null, targetType } as FindOptionsWhere<ImprovementPolicyEntity>,
    });
    if (scoped) return scoped;
    if (scope.scopeType !== MemoryScopeType.USER || scope.scopeId) {
      const global = await this.policyRepo.findOne({
        where: { scopeType: MemoryScopeType.USER, scopeId: null, targetType } as unknown as FindOptionsWhere<ImprovementPolicyEntity>,
      });
      if (global) return global;
    }
    return this.policyRepo.create({
      scopeType: scope.scopeType,
      scopeId: scope.scopeId ?? null,
      targetType,
      mode: ImprovementPolicyMode.REQUEST_REVIEW,
      inactivityTimeoutMinutes: 10,
      evaluationEnabled: true,
    });
  }

  async upsertPolicy(
    input: ImprovementScope & {
      targetType: ImprovementTargetType;
      mode: ImprovementPolicyMode;
      inactivityTimeoutMinutes?: number | null;
      evaluationEnabled?: boolean;
    },
  ): Promise<ImprovementPolicyEntity> {
    const existing = await this.policyRepo.findOne({
      where: { scopeType: input.scopeType, scopeId: input.scopeId ?? null, targetType: input.targetType } as FindOptionsWhere<ImprovementPolicyEntity>,
    });
    if (existing) {
      const update: Partial<ImprovementPolicyEntity> = { mode: input.mode };
      if (input.inactivityTimeoutMinutes !== undefined) update.inactivityTimeoutMinutes = input.inactivityTimeoutMinutes;
      if (input.evaluationEnabled !== undefined) update.evaluationEnabled = input.evaluationEnabled;
      await this.policyRepo.update(existing.id, update);
      return (await this.policyRepo.findOneBy({ id: existing.id })) as ImprovementPolicyEntity;
    }
    return this.policyRepo.save(
      this.policyRepo.create({
        ...input,
        scopeId: input.scopeId ?? null,
        inactivityTimeoutMinutes: input.inactivityTimeoutMinutes ?? 10,
        evaluationEnabled: input.evaluationEnabled ?? true,
      }),
    );
  }

  createSignal(data: Partial<ImprovementSignalEntity>): Promise<ImprovementSignalEntity> {
    return this.signalRepo.save(this.signalRepo.create(data));
  }

  querySignals(input?: Partial<ImprovementScope> & { take?: number }): Promise<ImprovementSignalEntity[]> {
    return this.signalRepo.find({
      where: {
        ...(input?.scopeType ? { scopeType: input.scopeType } : {}),
        ...(input?.scopeId !== undefined ? { scopeId: input.scopeId ?? null } : {}),
      } as FindOptionsWhere<ImprovementSignalEntity>,
      order: { createdAt: 'DESC' },
      take: input?.take ?? 100,
    });
  }

  findUnprocessedSignals(filter: { conversationId?: UUID; taskId?: UUID }): Promise<ImprovementSignalEntity[]> {
    return this.signalRepo.find({
      where: {
        ...(filter.conversationId ? { conversationId: filter.conversationId } : {}),
        ...(filter.taskId ? { taskId: filter.taskId } : {}),
        processedAt: null,
      } as unknown as FindOptionsWhere<ImprovementSignalEntity>,
      order: { createdAt: 'ASC' },
    });
  }

  findConversationIdsWithUnprocessedSignals(): Promise<string[]> {
    return this.signalRepo
      .createQueryBuilder('signal')
      .select('DISTINCT signal.conversationId', 'conversationId')
      .where('signal.conversationId IS NOT NULL')
      .andWhere('signal.processedAt IS NULL')
      .getRawMany()
      .then((rows) => rows.map((r) => r.conversationId).filter(Boolean));
  }

  async markSignalsAsProcessed(ids: UUID[]): Promise<void> {
    if (ids.length === 0) return;
    await this.signalRepo.update(ids, { processedAt: new Date() });
  }

  createProposal(data: Partial<ImprovementProposalEntity>): Promise<ImprovementProposalEntity> {
    return this.proposalRepo.save(this.proposalRepo.create(data));
  }

  async updateProposalStatus(id: UUID, status: ImprovementProposalStatus): Promise<ImprovementProposalEntity | null> {
    await this.proposalRepo.update(id, { status });
    return this.findProposalById(id);
  }

  findProposalById(id: UUID): Promise<ImprovementProposalEntity | null> {
    return this.proposalRepo.findOne({ where: { id } });
  }

  queryProposals(input?: Partial<ImprovementScope> & { status?: ImprovementProposalStatus; take?: number }): Promise<ImprovementProposalEntity[]> {
    return this.proposalRepo.find({
      where: {
        ...(input?.scopeType ? { scopeType: input.scopeType } : {}),
        ...(input?.scopeId !== undefined ? { scopeId: input.scopeId ?? null } : {}),
        ...(input?.status ? { status: input.status } : {}),
      } as FindOptionsWhere<ImprovementProposalEntity>,
      order: { updatedAt: 'DESC' },
      take: input?.take ?? 100,
    });
  }

  createRevision(data: Partial<ImprovementRevisionEntity>): Promise<ImprovementRevisionEntity> {
    return this.revisionRepo.save(this.revisionRepo.create(data));
  }

  queryRevisions(input?: { proposalId?: UUID; targetId?: UUID; take?: number }): Promise<ImprovementRevisionEntity[]> {
    return this.revisionRepo.find({
      where: {
        ...(input?.proposalId ? { proposalId: input.proposalId } : {}),
        ...(input?.targetId ? { targetId: input.targetId } : {}),
      },
      order: { createdAt: 'DESC' },
      take: input?.take ?? 100,
    });
  }
}
