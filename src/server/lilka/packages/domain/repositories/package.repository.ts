import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { In, Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import type {
  AgencyExportView,
  AgentExportView,
  CommandExportView,
  SkillExportView,
  StepExportView,
} from '../types/export-views';

const AGENCY_EXPORT_RELATIONS = [
  'steps',
  'steps.agent',
  'steps.agent.model',
  'steps.agent.model.provider',
  'steps.agent.toolPermissions',
  'steps.agent.toolPermissions.tool',
  'steps.agent.skills',
  'steps.agent.skills.group',
  'steps.agent.skills.files',
  'steps.subAgency',
  'steps.subAgency.steps',
  'steps.returnToStep',
  'steps.parent',
  'steps.parallelChildren',
  'steps.parallelChildren.agent',
  'steps.parallelChildren.agent.model',
  'steps.parallelChildren.agent.model.provider',
  'steps.parallelChildren.agent.toolPermissions',
  'steps.parallelChildren.agent.toolPermissions.tool',
  'steps.parallelChildren.agent.skills',
  'steps.parallelChildren.agent.skills.group',
  'steps.parallelChildren.agent.skills.files',
  'steps.parallelChildren.parent',
] as const;

const AGENT_EXPORT_RELATIONS = ['model', 'model.provider', 'toolPermissions', 'toolPermissions.tool', 'skills', 'skills.group', 'skills.files'] as const;

const SKILL_EXPORT_RELATIONS = ['group', 'files'] as const;

@Injectable()
export class PackageRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AgencyEntity)
    private readonly agencyRepo: Repository<AgencyEntity>,
    @InjectRepository(AgentEntity)
    private readonly agentRepo: Repository<AgentEntity>,
    @InjectRepository(SkillEntity)
    private readonly skillRepo: Repository<SkillEntity>,
    @InjectRepository(CommandEntity)
    private readonly commandRepo: Repository<CommandEntity>,
    @InjectRepository(ModelEntity)
    private readonly modelRepo: Repository<ModelEntity>,
    @InjectRepository(ToolEntity)
    private readonly toolRepo: Repository<ToolEntity>,
  ) {}

  // ----- Export lookups -----

  async findAgencyForExport(id: string): Promise<AgencyExportView | null> {
    this.logger.info(`input=${id}`);
    const agency = await this.agencyRepo.findOne({
      where: { id },
      relations: [...AGENCY_EXPORT_RELATIONS],
    });
    this.logger.info('completed');
    return agency ? this.toAgencyExportView(agency) : null;
  }

  async findAgentForExport(id: string): Promise<AgentExportView | null> {
    this.logger.info(`input=${id}`);
    const agent = await this.agentRepo.findOne({
      where: { id },
      relations: [...AGENT_EXPORT_RELATIONS],
    });
    this.logger.info('completed');
    return agent ? this.toAgentExportView(agent) : null;
  }

  async findSkillForExport(id: string): Promise<SkillExportView | null> {
    this.logger.info(`input=${id}`);
    const skill = await this.skillRepo.findOne({
      where: { id },
      relations: [...SKILL_EXPORT_RELATIONS],
    });
    this.logger.info('completed');
    return skill ? this.toSkillExportView(skill) : null;
  }

  async findCommandsByAgentNames(agentNames: string[]): Promise<CommandExportView[]> {
    this.logger.info(`input=${JSON.stringify(agentNames)}`);
    if (agentNames.length === 0) return [];
    const commands = await this.commandRepo.find({
      where: { agent: { name: In(agentNames) } },
      relations: ['agent'],
    });
    this.logger.info('completed');
    return commands.map((cmd) => ({
      name: cmd.name,
      description: cmd.description,
      inputTemplate: cmd.inputTemplate ?? null,
      agent: { name: cmd.agent.name },
    }));
  }

  // ----- External ref lookups (used by validator + import) -----

  async findModelByNameWithProvider(name: string): Promise<ModelEntity | null> {
    this.logger.info(`input=${name}`);
    const result = this.modelRepo.findOne({
      where: { name },
      relations: ['provider'],
    });
    this.logger.info('completed');
    return result;
  }

  async findToolByName(name: string): Promise<ToolEntity | null> {
    this.logger.info(`input=${name}`);
    const result = this.toolRepo.findOne({ where: { name } });
    this.logger.info('completed');
    return result;
  }

  // ----- Entity → export-view projections (keep TypeORM entities out of the domain) -----

  private toSkillExportView(skill: SkillEntity): SkillExportView {
    return {
      name: skill.name,
      description: skill.description,
      group: skill.group ? { name: skill.group.name } : null,
      files: (skill.files ?? []).map((f) => ({ path: f.path, content: f.content })),
    };
  }

  private toAgentExportView(agent: AgentEntity): AgentExportView {
    return {
      name: agent.name,
      description: agent.description,
      systemPrompt: agent.systemPrompt,
      temperature: agent.temperature ?? null,
      maxTokens: agent.maxTokens ?? null,
      topP: agent.topP ?? null,
      presencePenalty: agent.presencePenalty ?? null,
      frequencyPenalty: agent.frequencyPenalty ?? null,
      model: agent.model ? { name: agent.model.name, provider: { name: agent.model.provider.name } } : null,
      toolPermissions: (agent.toolPermissions ?? []).map((tp) => ({ tool: { name: tp.tool.name } })),
      skills: (agent.skills ?? []).map((s) => this.toSkillExportView(s)),
    };
  }

  private toStepExportView(step: StepEntity): StepExportView {
    return {
      id: step.id,
      name: step.name,
      description: step.description ?? null,
      order: step.order,
      isQualityGate: step.isQualityGate,
      maxRetries: step.maxRetries,
      numberOfReexecutions: step.numberOfReexecutions ?? null,
      returnToStep: step.returnToStep ? { name: step.returnToStep.name } : null,
      parent: step.parent ? { name: step.parent.name } : null,
      agent: step.agent ? this.toAgentExportView(step.agent) : null,
      subAgency: step.subAgency ? this.toAgencyExportView(step.subAgency) : null,
      parallelChildren: (step.parallelChildren ?? []).map((child) => this.toStepExportView(child)),
    };
  }

  private toAgencyExportView(agency: AgencyEntity): AgencyExportView {
    return {
      id: agency.id,
      name: agency.name,
      description: agency.description,
      outputFormat: agency.outputFormat,
      enableDirectChat: agency.enableDirectChat,
      steps: (agency.steps ?? []).map((step) => this.toStepExportView(step)),
    };
  }
}
