import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';

export type ImprovementProposalCreateData = {
  targetType: ImprovementTargetType;
  targetId?: string | null;
  targetName?: string | null;
  projectId?: string | null;
  title: string;
  rationale?: string | null;
  proposedChange?: Record<string, unknown> | null;
  validationPlan?: string | null;
  riskAssessment?: string | null;
  metadata?: Record<string, unknown> | null;
  source?: string | null;
  idempotencyKey?: string | null;
  status?: ImprovementProposalStatus;
};

const VALID_STATUSES = new Set<string>(Object.values(ImprovementProposalStatus));
const VALID_TARGET_TYPES = new Set<string>(Object.values(ImprovementTargetType));

// Legacy values persisted by older app versions that no longer exist in the
// current enums. Reads normalize these so that the strict Zod output schema
// keeps passing (no more HTTP 500) and the client renders known labels.
const LEGACY_STATUS_MAP: Record<string, ImprovementProposalStatus> = {
  // biome-ignore lint/style/useNamingConvention: legacy persisted enum value
  pending_review: ImprovementProposalStatus.PENDING,
};
const LEGACY_TARGET_TYPE_MAP: Record<string, ImprovementTargetType> = {
  // biome-ignore lint/style/useNamingConvention: legacy persisted enum value
  skill_file: ImprovementTargetType.SKILL,
};

/**
 * Normalizes a persisted proposal so its enum fields are always valid for the
 * current schema. Returns `null` when the row cannot be represented at all
 * (e.g. legacy `targetType='memory'` has no current equivalent), so callers can
 * omit it from lists instead of failing output validation for the whole query.
 */
export function normalizeImprovementProposal(entity: ImprovementProposalEntity): ImprovementProposalEntity | null {
  const status = VALID_STATUSES.has(entity.status) ? entity.status : (LEGACY_STATUS_MAP[entity.status] ?? null);
  const targetType = VALID_TARGET_TYPES.has(entity.targetType) ? entity.targetType : (LEGACY_TARGET_TYPE_MAP[entity.targetType] ?? null);
  if (!status || !targetType) return null;
  if (status === entity.status && targetType === entity.targetType) return entity;
  return Object.assign(entity, { status, targetType });
}

@Injectable()
export class ImprovementProposalRepository {
  constructor(
    @InjectRepository(ImprovementProposalEntity)
    private readonly repository: Repository<ImprovementProposalEntity>,
  ) {}

  async create(data: ImprovementProposalCreateData): Promise<ImprovementProposalEntity> {
    if (data.idempotencyKey) {
      const existing = await this.repository.findOne({ where: { idempotencyKey: data.idempotencyKey } });
      if (existing) return existing;
    }
    const entity = this.repository.create({
      ...data,
      status: data.status ?? ImprovementProposalStatus.PENDING,
    });
    try {
      return await this.repository.save(entity);
    } catch (error) {
      if (data.idempotencyKey) {
        const existing = await this.repository.findOne({ where: { idempotencyKey: data.idempotencyKey } });
        if (existing) return existing;
      }
      throw error;
    }
  }

  async findById(id: string): Promise<ImprovementProposalEntity | null> {
    const entity = await this.repository.findOne({ where: { id } });
    return entity ? normalizeImprovementProposal(entity) : null;
  }

  async findAll(opts?: { status?: ImprovementProposalStatus; limit?: number }): Promise<ImprovementProposalEntity[]> {
    const limit = Math.max(1, Math.min(opts?.limit ?? 50, 200));
    const entities = await this.repository.find({
      ...(opts?.status ? { where: { status: opts.status } } : {}),
      order: { createdAt: 'DESC' },
      take: limit,
    });
    return entities.map(normalizeImprovementProposal).filter((entity): entity is ImprovementProposalEntity => entity !== null);
  }

  async updateStatus(id: string, status: ImprovementProposalStatus, expectedStatus = ImprovementProposalStatus.PENDING): Promise<ImprovementProposalEntity> {
    const compatibleStatuses = [
      expectedStatus,
      ...Object.entries(LEGACY_STATUS_MAP)
        .filter(([, normalized]) => normalized === expectedStatus)
        .map(([legacy]) => legacy as ImprovementProposalStatus),
    ];
    const result = await this.repository.update({ id, status: In(compatibleStatuses) }, { status });
    if (result.affected !== 1) throw new ConflictException(`Improvement proposal ${id} changed during review`);
    const updated = await this.findById(id);
    if (!updated) throw new Error(`Improvement proposal ${id} not found after update`);
    return updated;
  }
}
