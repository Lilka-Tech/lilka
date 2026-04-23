import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { In, IsNull, Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentToolPermissionEntity } from '@/server/lilka/agents/domain/entities/agent-tool-permission.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { PackageResourceContract } from '../../domain/contracts/package-resource.contract';
import type { ModelLookupView, ToolLookupView } from '../../domain/dtos/package.dto';
import type { AgencyExportView, AgentExportView, CommandExportView, SkillExportView, StepExportView } from '../../domain/dtos/package.dto';

const AGENT_RELATIONS = ['model', 'model.provider', 'skills', 'skills.group'] as const;

@Injectable()
export class PackageResourceAdapter implements PackageResourceContract {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AgencyEntity)
    private readonly agencyRepo: Repository<AgencyEntity>,
    @InjectRepository(AgentEntity)
    private readonly agentRepo: Repository<AgentEntity>,
    @InjectRepository(AgentToolPermissionEntity)
    private readonly toolPermissionRepo: Repository<AgentToolPermissionEntity>,
    @InjectRepository(SkillEntity)
    private readonly skillRepo: Repository<SkillEntity>,
    @InjectRepository(SkillFileEntity)
    private readonly skillFileRepo: Repository<SkillFileEntity>,
    @InjectRepository(StepEntity)
    private readonly stepRepo: Repository<StepEntity>,
    @InjectRepository(CommandEntity)
    private readonly commandRepo: Repository<CommandEntity>,
    @InjectRepository(ModelEntity)
    private readonly modelRepo: Repository<ModelEntity>,
    @InjectRepository(ToolEntity)
    private readonly toolRepo: Repository<ToolEntity>,
  ) {}

  async findAgencyForExport(id: string): Promise<AgencyExportView | null> {
    this.logger.info(`input=${id}`);
    const agency = await this.agencyRepo.findOne({ where: { id } });
    if (!agency) {
      this.logger.info('completed');
      return null;
    }
    const result = await this.buildAgencyExportView(agency, new Set());
    this.logger.info('completed');
    return result;
  }

  async findAgentForExport(id: string): Promise<AgentExportView | null> {
    this.logger.info(`input=${id}`);
    const agent = await this.agentRepo.findOne({
      where: { id },
      relations: [...AGENT_RELATIONS],
    });
    if (!agent) {
      this.logger.info('completed');
      return null;
    }
    const result = await this.buildAgentExportView(agent);
    this.logger.info('completed');
    return result;
  }

  async findSkillForExport(id: string): Promise<SkillExportView | null> {
    this.logger.info(`input=${id}`);
    const skill = await this.skillRepo.findOne({ where: { id }, relations: ['group'] });
    if (!skill) {
      this.logger.info('completed');
      return null;
    }
    const files = await this.skillFileRepo.find({ where: { skill: { id: skill.id } } });
    this.logger.info('completed');
    return this.toSkillExportView(skill, files);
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

  async findModelByNameWithProvider(name: string): Promise<ModelLookupView | null> {
    this.logger.info(`input=${name}`);
    const model = await this.modelRepo.findOne({
      where: { name },
      relations: ['provider'],
    });
    this.logger.info('completed');
    if (!model) return null;
    return { id: model.id, provider: { name: model.provider.name } };
  }

  async findToolByName(name: string): Promise<ToolLookupView | null> {
    this.logger.info(`input=${name}`);
    const tool = await this.toolRepo.findOne({ where: { name } });
    this.logger.info('completed');
    if (!tool) return null;
    return { id: tool.id, name: tool.name };
  }

  // ----- Hydration helpers -----

  private async buildAgencyExportView(agency: AgencyEntity, visited: Set<string>): Promise<AgencyExportView> {
    if (visited.has(agency.id)) {
      return {
        id: agency.id,
        name: agency.name,
        description: agency.description,
        outputFormat: agency.outputFormat,
        enableDirectChat: agency.enableDirectChat,
        steps: [],
      };
    }
    visited.add(agency.id);

    const rootSteps = await this.stepRepo.find({
      where: { agencyId: agency.id, parentId: IsNull() },
      relations: ['agent', 'subAgency', 'returnToStep', 'parent'],
      order: { order: 'ASC' },
    });
    const stepViews = await Promise.all(rootSteps.map((step) => this.buildStepExportView(step, visited)));
    return {
      id: agency.id,
      name: agency.name,
      description: agency.description,
      outputFormat: agency.outputFormat,
      enableDirectChat: agency.enableDirectChat,
      steps: stepViews,
    };
  }

  private async buildStepExportView(step: StepEntity, visited: Set<string>): Promise<StepExportView> {
    const agent = step.agent
      ? await this.agentRepo.findOne({ where: { id: step.agent.id }, relations: [...AGENT_RELATIONS] })
      : null;
    const subAgency = step.subAgency ? await this.buildAgencyExportView(step.subAgency, visited) : null;
    const parallelChildren = await this.stepRepo.find({
      where: { parentId: step.id },
      relations: ['agent', 'subAgency', 'returnToStep', 'parent'],
      order: { order: 'ASC' },
    });
    const parallelChildrenViews = await Promise.all(parallelChildren.map((child) => this.buildStepExportView(child, visited)));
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
      agent: agent ? await this.buildAgentExportView(agent) : null,
      subAgency,
      parallelChildren: parallelChildrenViews,
    };
  }

  private async buildAgentExportView(agent: AgentEntity): Promise<AgentExportView> {
    const toolPermissions = await this.toolPermissionRepo.find({
      where: { agentId: agent.id },
      relations: ['tool'],
    });
    const skillsWithFiles = await Promise.all(
      (agent.skills ?? []).map(async (skill) => {
        const files = await this.skillFileRepo.find({ where: { skill: { id: skill.id } } });
        return this.toSkillExportView(skill, files);
      }),
    );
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
      toolPermissions: toolPermissions.map((tp) => ({ tool: { name: tp.tool.name } })),
      skills: skillsWithFiles,
    };
  }

  private toSkillExportView(skill: SkillEntity, files: SkillFileEntity[]): SkillExportView {
    return {
      name: skill.name,
      description: skill.description,
      group: skill.group ? { name: skill.group.name } : null,
      files: files.map((f) => ({ path: f.path, content: f.content })),
    };
  }
}
