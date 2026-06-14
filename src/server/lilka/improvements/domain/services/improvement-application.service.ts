import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import {
  AgencyImprovementTargetContract,
  AgentImprovementTargetContract,
  type ImprovementAgencyTargetStep,
  SkillFileImprovementTargetContract,
  SkillImprovementTargetContract,
} from '../contracts/improvement-targets.contract';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class ImprovementApplicationService {
  constructor(
    private readonly repository: ImprovementRepository,
    private readonly agentTargets: AgentImprovementTargetContract,
    private readonly agencyTargets: AgencyImprovementTargetContract,
    private readonly skillTargets: SkillImprovementTargetContract,
    private readonly skillFileTargets: SkillFileImprovementTargetContract,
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
      const agent = await this.agentTargets.queryById(proposal.targetId);
      return { id: agent.id, systemPrompt: agent.systemPrompt ?? null };
    }
    if (proposal.targetType === ImprovementTargetType.SKILL_FILE) {
      if (!proposal.targetId) return null;
      const file = await this.skillFileTargets.findById(proposal.targetId);
      return file ? { id: file.id, path: file.path, content: file.content } : null;
    }
    if (proposal.targetType === ImprovementTargetType.AGENCY) {
      if (!proposal.targetId) return null;
      return this.agencyTargets.queryById(proposal.targetId);
    }
    if (proposal.targetType === ImprovementTargetType.SKILL) return null;
    return null;
  }

  private async applyTarget(proposal: ImprovementProposalEntity): Promise<ImprovementSnapshot> {
    const change = proposal.proposedChange;
    if (proposal.targetType === ImprovementTargetType.AGENT_PROMPT) {
      const systemPrompt = this.requiredString(change.systemPrompt, 'systemPrompt');
      if (!proposal.targetId) throw new BadRequestException('agent_prompt proposal requires targetId');
      const agent = await this.agentTargets.updateSystemPrompt(proposal.targetId, systemPrompt);
      return { id: agent.id, systemPrompt: agent.systemPrompt };
    }

    if (proposal.targetType === ImprovementTargetType.SKILL_FILE) {
      const content = this.requiredString(change.content, 'content');
      if (!proposal.targetId) throw new BadRequestException('skill_file proposal requires targetId');
      const file = await this.skillFileTargets.updateContent(proposal.targetId, content);
      if (!file) throw new NotFoundException(`Skill file not found: ${proposal.targetId}`);
      return { id: file.id, path: file.path, content: file.content };
    }

    if (proposal.targetType === ImprovementTargetType.SKILL) {
      if (proposal.targetId) throw new BadRequestException('skill proposal creates a new skill and must not set targetId');
      const name = this.requiredString(change.name, 'name');
      const description = this.requiredString(change.description, 'description');
      const files = this.requiredSkillFiles(change.files);
      const skill = await this.skillTargets.create({ name, description, files });
      return { id: skill.id, name: skill.name, description: skill.description, files: skill.files };
    }

    if (proposal.targetType === ImprovementTargetType.AGENCY) {
      if (!proposal.targetId) throw new BadRequestException('agency proposal requires targetId');
      const steps = this.requiredAgencySteps(change.steps);
      const agency = await this.agencyTargets.updateFlow(proposal.targetId, {
        name: this.optionalString(change.name, 'name') ?? undefined,
        description: this.optionalString(change.description, 'description') ?? undefined,
        outputPath: this.optionalNullableString(change.outputPath, 'outputPath'),
        outputFormat: this.optionalString(change.outputFormat, 'outputFormat') ?? undefined,
        steps,
      });
      return {
        id: agency.id,
        name: agency.name,
        description: agency.description,
        outputPath: agency.outputPath,
        outputFormat: agency.outputFormat,
        steps: agency.steps,
      };
    }

    throw new BadRequestException(`Unsupported improvement target: ${proposal.targetType}`);
  }

  private resolveRevisionTargetId(proposal: ImprovementProposalEntity, afterSnapshot: ImprovementSnapshot): UUID | null {
    return proposal.targetId ?? (typeof afterSnapshot.id === 'string' ? afterSnapshot.id : null);
  }

  private requiredString(value: unknown, field: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) throw new BadRequestException(`proposedChange.${field} is required`);
    return value;
  }

  private requiredSkillFiles(value: unknown): Array<{ path: string; content: string }> {
    if (!Array.isArray(value) || value.length === 0) throw new BadRequestException('proposedChange.files is required');
    const files = value.map((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new BadRequestException(`proposedChange.files[${index}] must be an object`);
      const record = item as Record<string, unknown>;
      return {
        path: this.requiredString(record.path, `files[${index}].path`).trim(),
        content: this.requiredString(record.content, `files[${index}].content`),
      };
    });
    if (!files.some((file) => file.path === 'SKILL.md')) throw new BadRequestException('proposedChange.files must include SKILL.md');
    return files;
  }

  private requiredAgencySteps(value: unknown): ImprovementAgencyTargetStep[] {
    if (!Array.isArray(value) || value.length === 0) throw new BadRequestException('proposedChange.steps is required');
    return value.map((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new BadRequestException(`proposedChange.steps[${index}] must be an object`);
      const record = item as Record<string, unknown>;
      return {
        key: this.optionalString(record.key, `steps[${index}].key`) ?? undefined,
        name: this.requiredString(record.name, `steps[${index}].name`).trim(),
        description: this.optionalNullableString(record.description, `steps[${index}].description`),
        order: this.optionalNumber(record.order, `steps[${index}].order`) ?? index,
        agentId: this.optionalNullableUuid(record.agentId, `steps[${index}].agentId`),
        subAgencyId: this.optionalNullableUuid(record.subAgencyId, `steps[${index}].subAgencyId`),
        parentKey: this.optionalNullableString(record.parentKey, `steps[${index}].parentKey`),
        isQualityGate: typeof record.isQualityGate === 'boolean' ? record.isQualityGate : false,
        returnToStepKey: this.optionalNullableString(record.returnToStepKey, `steps[${index}].returnToStepKey`),
        maxRetries: this.optionalNumber(record.maxRetries, `steps[${index}].maxRetries`),
        numberOfReexecutions: this.optionalNumber(record.numberOfReexecutions, `steps[${index}].numberOfReexecutions`),
      };
    });
  }

  private optionalString(value: unknown, field: string): string | null {
    if (value === undefined) return null;
    if (typeof value !== 'string') throw new BadRequestException(`proposedChange.${field} must be a string`);
    return value;
  }

  private optionalNullableString(value: unknown, field: string): string | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value !== 'string') throw new BadRequestException(`proposedChange.${field} must be a string or null`);
    return value;
  }

  private optionalNumber(value: unknown, field: string): number | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new BadRequestException(`proposedChange.${field} must be a number`);
    return value;
  }

  private optionalNullableUuid(value: unknown, field: string): UUID | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(`proposedChange.${field} must be a UUID string or null`);
    return value as UUID;
  }
}

type ImprovementSnapshot = {
  id: UUID;
  systemPrompt?: string | null;
  name?: string;
  description?: string;
  files?: Array<{ id?: UUID; path: string; content: string }>;
  path?: string;
  content?: string;
  outputPath?: string | null;
  outputFormat?: string | null;
  steps?: ImprovementAgencyTargetStep[];
};
