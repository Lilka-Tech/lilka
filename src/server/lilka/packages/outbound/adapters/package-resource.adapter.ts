import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { QueryCommandsByAgentNamesUseCase } from '@/server/lilka/commands/domain/use-cases/query-commands-by-agent-names.use-case';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillRepository } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { SkillFilePathPolicy } from '@/server/lilka/skills/domain/services/skill-file-path.policy';
import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolRepository } from '@/server/lilka/tools/domain/repositories/tool.repository';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import {
  AgencyExportView,
  AgentExportView,
  CommandExportView,
  ModelLookupView,
  PackageResourceContract,
  SkillExportView,
  StepExportView,
  ToolLookupView,
} from '../../domain/contracts/package-resource.contract';

@Injectable()
export class PackageResourceAdapter implements PackageResourceContract {
  constructor(
    @InjectPinoLogger(PackageResourceAdapter.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepo: AgencyRepository,
    private readonly agentRepo: AgentRepository,
    @InjectRepository(ToolCallPermissionEntity)
    private readonly toolCallPermissionRepo: Repository<ToolCallPermissionEntity>,
    private readonly queryCommandsByAgentNamesUseCase: QueryCommandsByAgentNamesUseCase,
    private readonly modelRepo: ModelsRepository,
    private readonly skillRepo: SkillRepository,
    private readonly stepRepo: StepRepository,
    private readonly toolRepo: ToolRepository,
  ) {}

  async findAgencyForExport(id: string): Promise<AgencyExportView | null> {
    this.logger.info(`input=${id}`);
    const agency = await this.findAgencyById(id);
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
    const agent = await this.findAgentById(id);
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
    const skill = await this.skillRepo.findByIdWithGroup(id);
    if (!skill) {
      this.logger.info('completed');
      return null;
    }
    const files = await this.skillRepo.findFilesBySkillId(skill.id);
    this.logger.info('completed');
    return this.toSkillExportView(skill, files);
  }

  async findCommandsByAgentNames(agentNames: string[]): Promise<CommandExportView[]> {
    this.logger.info(`input=${JSON.stringify(agentNames)}`);
    const commands = await this.queryCommandsByAgentNamesUseCase.execute(agentNames);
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
    const model = await this.modelRepo.findByNameWithProvider(name);
    this.logger.info('completed');
    if (!model) return null;
    return { id: model.id, provider: { name: model.provider.name } };
  }

  async findToolByName(name: string): Promise<ToolLookupView | null> {
    this.logger.info(`input=${name}`);
    const tool = await this.toolRepo.findOneByName(name);
    this.logger.info('completed');
    if (!tool) return null;
    return { id: tool.id, name: tool.name };
  }

  private async buildAgencyExportView(agency: AgencyEntity, visited: Set<string>): Promise<AgencyExportView> {
    if (visited.has(agency.id)) {
      return {
        id: agency.id,
        name: agency.name,
        description: agency.description,
        outputFormat: agency.outputFormat,
        steps: [],
      };
    }
    visited.add(agency.id);

    const rootSteps = await this.stepRepo.findRootStepsByAgency(agency.id);
    const stepViews = await Promise.all(rootSteps.map((step) => this.buildStepExportView(step, visited)));
    return {
      id: agency.id,
      name: agency.name,
      description: agency.description,
      outputFormat: agency.outputFormat,
      steps: stepViews,
    };
  }

  private async buildStepExportView(step: StepEntity, visited: Set<string>): Promise<StepExportView> {
    const agent = step.agent ? await this.findAgentById(step.agent.id) : null;
    const subAgency = step.subAgency ? await this.buildAgencyExportView(step.subAgency, visited) : null;
    const parallelChildren = await this.stepRepo.findChildrenByParentId(step.id);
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
    const toolCallPermissions = await this.toolCallPermissionRepo.find({
      where: { agentId: agent.id },
      relations: ['tool', 'mcp'],
    });
    const toolCallToolPermissions = toolCallPermissions.filter((permission) => permission.kind === ToolCallPermissionKind.TOOL && permission.tool);
    const skillsWithFiles = await Promise.all(
      (agent.skills ?? []).map(async (skill) => {
        const files = await this.skillRepo.findFilesBySkillId(skill.id);
        return this.toSkillExportView(skill, files);
      }),
    );
    return {
      name: agent.name,
      description: agent.description,
      systemPrompt: agent.systemPrompt ?? '',
      temperature: agent.temperature ?? null,
      maxTokens: agent.maxTokens ?? null,
      topP: agent.topP ?? null,
      presencePenalty: agent.presencePenalty ?? null,
      frequencyPenalty: agent.frequencyPenalty ?? null,
      model: agent.model ? { name: agent.model.name, provider: { name: agent.model.provider.name } } : null,
      toolCallPermissions: toolCallToolPermissions.flatMap((permission) =>
        permission.tool?.name ? [{ kind: 'tool', tool: { name: permission.tool.name } }] : [],
      ),
      skills: skillsWithFiles,
    };
  }

  private toSkillExportView(skill: SkillEntity, files: SkillFileEntity[]): SkillExportView {
    return {
      name: skill.name,
      description: skill.description,
      group: skill.group ? { name: skill.group.name } : null,
      files: SkillFilePathPolicy.filterSkillFiles(files).map((f) => ({ path: f.path, content: f.content })),
    };
  }

  private async findAgencyById(id: string): Promise<AgencyEntity | null> {
    try {
      return await this.agencyRepo.findById(id as never);
    } catch {
      return null;
    }
  }

  private async findAgentById(id: string): Promise<AgentEntity | null> {
    try {
      return await this.agentRepo.findAgentById(id as UUID);
    } catch {
      return null;
    }
  }
}
