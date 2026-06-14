import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { MemoryRepository } from '@/server/lilka/memories/domain/repositories/memory.repository';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { SkillRepository } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { SkillFileRepository } from '@/server/lilka/skills/domain/repositories/skill-file.repository';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import {
  type EvaluatorAgency,
  type EvaluatorAgencyStep,
  type EvaluatorAgencySummary,
  type EvaluatorAgent,
  type EvaluatorAgentSummary,
  EvaluatorContextContract,
  type EvaluatorMemory,
  type EvaluatorMessage,
  type EvaluatorSkillFile,
  type EvaluatorSkillSummary,
} from '../../domain/contracts/evaluator-context.contract';

@Injectable()
export class EvaluatorContextAdapter implements EvaluatorContextContract {
  constructor(
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
    private readonly agentRepository: AgentRepository,
    private readonly skillFileRepository: SkillFileRepository,
    private readonly skillRepository: SkillRepository,
    private readonly memoryRepository: MemoryRepository,
    private readonly agencyRepository: AgencyRepository,
    private readonly stepRepository: StepRepository,
  ) {}

  async queryConversationHistory(conversationId: UUID): Promise<EvaluatorMessage[]> {
    const messages = await this.messageRepo.find({
      where: { conversationId },
      order: { createdAt: 'ASC' },
      take: 50,
    });
    return messages.map((m) => ({
      role: m.role,
      content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
      createdAt: m.createdAt,
    }));
  }

  async queryAgentDetails(agentId: UUID): Promise<EvaluatorAgent | null> {
    try {
      const agent = await this.agentRepository.findAgentById(agentId);
      return {
        id: agent.id,
        name: agent.name,
        description: agent.description,
        type: agent.type,
        systemPrompt: agent.systemPrompt ?? '',
        temperature: agent.temperature,
        reasoningEffort: agent.reasoningEffort,
      };
    } catch {
      return null;
    }
  }

  async queryAgents(): Promise<EvaluatorAgentSummary[]> {
    const agents = await this.agentRepository.findAllAgents();
    return agents.map((agent) => ({
      id: agent.id,
      name: agent.name,
      description: agent.description,
      type: agent.type,
      skillIds: [],
      systemPromptPreview: this.preview(agent.systemPrompt ?? ''),
    }));
  }

  async querySkillFiles(skillId: UUID): Promise<EvaluatorSkillFile[]> {
    const files = await this.skillFileRepository.findBySkillId(skillId);
    return files.map((f) => ({ id: f.id, skillId: skillId as string, path: f.path, content: f.content }));
  }

  async querySkills(): Promise<EvaluatorSkillSummary[]> {
    const skills = await this.skillRepository.findAll();
    return skills.map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      fileCount: skill.files?.length ?? 0,
      filePaths: skill.files?.map((file) => file.path) ?? [],
    }));
  }

  async queryMemories(scopeType: string, scopeId: UUID | null): Promise<EvaluatorMemory[]> {
    const memories = await this.memoryRepository.queryMemories({
      scopeType: scopeType as MemoryScopeType,
      scopeId,
      active: true,
      take: 20,
    });
    return memories.map((m) => ({ id: m.id, title: m.title, content: m.content, tags: m.tags, active: m.active }));
  }

  async queryAgencyDetails(agencyId: UUID): Promise<EvaluatorAgency | null> {
    try {
      const agency = await this.agencyRepository.findById(agencyId);
      const steps = await this.stepRepository.findByAgencyIdOrdered(agencyId, true);
      return {
        id: agency.id,
        name: agency.name,
        description: agency.description,
        outputPath: agency.outputPath,
        outputFormat: agency.outputFormat,
        parentAgencyId: agency.parentAgencyId,
        steps: steps.map((step) => this.toAgencyStep(step as never)),
      };
    } catch {
      return null;
    }
  }

  async queryAgencies(): Promise<EvaluatorAgencySummary[]> {
    const agencies = await this.agencyRepository.findAll();
    return agencies.map((agency) => {
      const steps = agency.steps ?? [];
      return {
        id: agency.id,
        name: agency.name,
        description: agency.description,
        stepCount: steps.length,
        qualityGateCount: steps.filter((step) => step.isQualityGate).length,
        stepNames: steps
          .slice()
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
          .map((step) => step.name),
      };
    });
  }

  private preview(value: string): string {
    const normalized = value.replace(/\s+/g, ' ').trim();
    return normalized.length > 240 ? `${normalized.slice(0, 240)}...` : normalized;
  }

  private toAgencyStep(step: {
    id: UUID;
    agencyId: UUID;
    name: string;
    description?: string | null;
    order: number;
    agentId?: UUID | null;
    agent?: { name?: string | null } | null;
    subAgencyId?: UUID | null;
    subAgency?: { name?: string | null } | null;
    parentId?: UUID | null;
    isQualityGate?: boolean;
    returnToStepId?: UUID | null;
    returnToStep?: { name?: string | null } | null;
    maxRetries?: number | null;
    numberOfReexecutions?: number | null;
  }): EvaluatorAgencyStep {
    return {
      id: step.id,
      agencyId: step.agencyId,
      name: step.name,
      description: step.description,
      order: step.order,
      agentId: step.agentId,
      agentName: step.agent?.name ?? null,
      subAgencyId: step.subAgencyId,
      subAgencyName: step.subAgency?.name ?? null,
      parentId: step.parentId,
      isQualityGate: step.isQualityGate ?? false,
      returnToStepId: step.returnToStepId,
      returnToStepName: step.returnToStep?.name ?? null,
      maxRetries: step.maxRetries,
      numberOfReexecutions: step.numberOfReexecutions,
    };
  }
}
