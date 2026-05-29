import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { MemoryRepository } from '@/server/lilka/memories/domain/repositories/memory.repository';
import { CreateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/create-memory.use-case';
import { UpdateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/update-memory.use-case';
import { SkillFileRepository } from '@/server/lilka/skills/domain/repositories/skill-file.repository';
import { UpdateSkillFileUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill-file.use-case';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class ImprovementApplicationService {
  constructor(
    private readonly repository: ImprovementRepository,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly skillFileRepository: SkillFileRepository,
    private readonly updateSkillFileUseCase: UpdateSkillFileUseCase,
    private readonly createMemoryUseCase: CreateMemoryUseCase,
    private readonly updateMemoryUseCase: UpdateMemoryUseCase,
    private readonly memoryRepository: MemoryRepository,
  ) {}

  async apply(proposal: ImprovementProposalEntity, appliedBy: 'auto' | 'user') {
    if (proposal.status === ImprovementProposalStatus.APPLIED) return proposal;

    const beforeSnapshot = await this.snapshotBefore(proposal);
    const afterSnapshot = await this.applyTarget(proposal);

    await this.repository.createRevision({
      proposalId: proposal.id,
      targetType: proposal.targetType,
      targetId: this.resolveRevisionTargetId(proposal, afterSnapshot),
      beforeSnapshot,
      afterSnapshot,
      appliedBy,
      source: proposal.signalId ? `signal:${proposal.signalId}` : 'proposal',
    });

    const updated = await this.repository.updateProposalStatus(proposal.id, ImprovementProposalStatus.APPLIED);
    if (!updated) throw new NotFoundException(`Improvement proposal not found: ${proposal.id}`);
    return updated;
  }

  private async snapshotBefore(proposal: ImprovementProposalEntity): Promise<Record<string, unknown> | null> {
    if (proposal.targetType === ImprovementTargetType.AGENT_PROMPT) {
      if (!proposal.targetId) return null;
      const agent = await this.queryAgentByIdUseCase.execute(proposal.targetId);
      return { id: agent.id, systemPrompt: agent.systemPrompt };
    }
    if (proposal.targetType === ImprovementTargetType.SKILL_FILE) {
      if (!proposal.targetId) return null;
      const file = await this.skillFileRepository.findById(proposal.targetId);
      return file ? { id: file.id, path: file.path, content: file.content } : null;
    }
    if (proposal.targetType === ImprovementTargetType.MEMORY) {
      if (!proposal.targetId) return null;
      const memory = await this.memoryRepository.findMemoryById(proposal.targetId);
      return memory ? this.toMemorySnapshot(memory) : null;
    }
    return null;
  }

  private async applyTarget(proposal: ImprovementProposalEntity): Promise<MemorySnapshot> {
    const change = proposal.proposedChange;
    if (proposal.targetType === ImprovementTargetType.AGENT_PROMPT) {
      const systemPrompt = this.requiredString(change.systemPrompt, 'systemPrompt');
      if (!proposal.targetId) throw new BadRequestException('agent_prompt proposal requires targetId');
      const agent = await this.updateAgentUseCase.execute(proposal.targetId, { systemPrompt });
      return { id: agent.id, systemPrompt: agent.systemPrompt };
    }

    if (proposal.targetType === ImprovementTargetType.SKILL_FILE) {
      const content = this.requiredString(change.content, 'content');
      if (!proposal.targetId) throw new BadRequestException('skill_file proposal requires targetId');
      const file = await this.updateSkillFileUseCase.execute({ id: proposal.targetId, content });
      if (!file) throw new NotFoundException(`Skill file not found: ${proposal.targetId}`);
      return { id: file.id, path: file.path, content: file.content };
    }

    if (proposal.targetType === ImprovementTargetType.MEMORY) {
      if (proposal.targetId) {
        const update: Parameters<UpdateMemoryUseCase['execute']>[0] = { id: proposal.targetId };
        if (typeof change.title === 'string') update.title = change.title;
        if (typeof change.content === 'string') update.content = change.content;
        if (Array.isArray(change.tags)) update.tags = change.tags.filter((tag): tag is string => typeof tag === 'string');
        if ('metadata' in change) update.metadata = this.objectOrNull(change.metadata);

        const memory = await this.updateMemoryUseCase.execute({
          ...update,
        });
        return this.toMemorySnapshot(memory);
      }

      const memory = await this.createMemoryUseCase.execute({
        scopeType: proposal.scopeType,
        scopeId: proposal.scopeId ?? null,
        title: this.requiredString(change.title, 'title'),
        content: this.requiredString(change.content, 'content'),
        memoryStrategyId: typeof change.memoryStrategyId === 'string' ? change.memoryStrategyId : null,
        tags: Array.isArray(change.tags) ? change.tags.filter((tag): tag is string => typeof tag === 'string') : null,
        metadata: this.objectOrNull(change.metadata),
        source: `improvement:${proposal.id}`,
      });
      return this.toMemorySnapshot(memory);
    }

    throw new BadRequestException(`Unsupported improvement target: ${proposal.targetType}`);
  }

  private resolveRevisionTargetId(proposal: ImprovementProposalEntity, afterSnapshot: MemorySnapshot): UUID | null {
    return proposal.targetId ?? (typeof afterSnapshot.id === 'string' ? afterSnapshot.id : null);
  }

  private requiredString(value: unknown, field: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) throw new BadRequestException(`proposedChange.${field} is required`);
    return value;
  }

  private objectOrNull(value: unknown): Record<string, unknown> | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
    return null;
  }

  private toMemorySnapshot(memory: {
    id: UUID;
    scopeType: string;
    scopeId?: UUID | null;
    memoryStrategyId?: UUID | null;
    title: string;
    content: string;
    tags?: string[] | null;
    metadata?: Record<string, unknown> | null;
    active?: boolean;
    source?: string | null;
  }): MemorySnapshot {
    return {
      id: memory.id,
      scopeType: memory.scopeType,
      scopeId: memory.scopeId ?? null,
      memoryStrategyId: memory.memoryStrategyId ?? null,
      title: memory.title,
      content: memory.content,
      tags: memory.tags ?? null,
      metadata: memory.metadata ?? null,
      active: memory.active ?? true,
      source: memory.source ?? null,
    };
  }
}

type MemorySnapshot = {
  id: UUID;
  scopeType?: string;
  scopeId?: UUID | null;
  memoryStrategyId?: UUID | null;
  title?: string;
  content?: string;
  tags?: string[] | null;
  metadata?: Record<string, unknown> | null;
  active?: boolean;
  source?: string | null;
  systemPrompt?: string;
  path?: string;
};
