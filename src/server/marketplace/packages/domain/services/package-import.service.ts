import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentToolPermissionEntity } from '@/server/lilka/agents/domain/entities/agent-tool-permission.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import type { LilkaPackage, PackageAgency, PackageAgent, PackageCommand, PackageImportResult, PackageSkill, PackageStep } from '../types/package.types';
import { PackageValidatorService } from './package-validator.service';

@Injectable()
export class PackageImportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly validator: PackageValidatorService,
    @InjectRepository(ModelEntity)
    private readonly modelRepository: Repository<ModelEntity>,
    @InjectRepository(ToolEntity)
    private readonly toolRepository: Repository<ToolEntity>,
  ) {}

  async importPackage(pkg: LilkaPackage): Promise<PackageImportResult> {
    const validation = await this.validator.validate(pkg);
    if (!validation.valid) {
      throw new Error(`Package validation failed: ${validation.errors.join('; ')}`);
    }

    const warnings = [...validation.warnings];
    const createdIds: Record<string, string[]> = {
      skills: [],
      agents: [],
      agencies: [],
      commands: [],
    };

    await this.dataSource.transaction(async (manager) => {
      const skillIdMap = new Map<string, string>();
      const agentIdMap = new Map<string, string>();

      // 1. Create skills (from dependency array + root if type=skill)
      const allSkills = [...pkg.skills];
      if (pkg.type === 'skill' && pkg.skill) allSkills.push(pkg.skill);

      for (const skill of allSkills) {
        const id = await this.importSkill(skill, manager);
        skillIdMap.set(skill.name, id);
        createdIds.skills.push(id);
      }

      // 2. Create agents (from dependency array + root if type=agent)
      const allAgents = [...pkg.agents];
      if (pkg.type === 'agent' && pkg.agent) allAgents.push(pkg.agent);

      for (const agent of allAgents) {
        const id = await this.importAgent(agent, skillIdMap, manager);
        agentIdMap.set(agent.name, id);
        createdIds.agents.push(id);
      }

      // 3. Create commands
      for (const command of pkg.commands) {
        const id = await this.importCommand(command, agentIdMap, manager);
        createdIds.commands.push(id);
      }

      // 4. Create agency if type=agency
      if (pkg.type === 'agency' && pkg.agency) {
        const id = await this.importAgency(pkg.agency, agentIdMap, manager);
        createdIds.agencies.push(id);
      }
    });

    return { createdIds, warnings };
  }

  private async importSkill(skill: PackageSkill, manager: EntityManager): Promise<string> {
    const skillRepo = manager.getRepository(SkillEntity);
    const skillFileRepo = manager.getRepository(SkillFileEntity);
    const skillGroupRepo = manager.getRepository(SkillGroupEntity);

    const name = await this.resolveUniqueName(skill.name, skillRepo);

    let groupId: string | null = null;
    if (skill.groupName) {
      let group = await skillGroupRepo.findOne({ where: { name: skill.groupName } });
      if (!group) {
        group = skillGroupRepo.create({ name: skill.groupName });
        group = await skillGroupRepo.save(group);
      }
      groupId = group.id;
    }

    const entity = skillRepo.create({
      name,
      description: skill.description,
      groupId,
    } as Partial<SkillEntity>) as SkillEntity;
    const saved = await skillRepo.save(entity);

    for (const file of skill.files) {
      const fileEntity = skillFileRepo.create({
        path: file.path,
        content: file.content,
        skill: { id: saved.id },
      } as Partial<SkillFileEntity>) as SkillFileEntity;
      await skillFileRepo.save(fileEntity);
    }

    return saved.id;
  }

  private async importAgent(agent: PackageAgent, skillIdMap: Map<string, string>, manager: EntityManager): Promise<string> {
    const agentRepo = manager.getRepository(AgentEntity);
    const permissionRepo = manager.getRepository(AgentToolPermissionEntity);

    const name = await this.resolveUniqueName(agent.name, agentRepo);

    // Resolve model
    let modelId: string | null = null;
    if (agent.modelRef) {
      const model = await this.modelRepository.findOne({
        where: { name: agent.modelRef.modelName },
        relations: ['provider'],
      });
      if (model && model.provider.name === agent.modelRef.providerName) {
        modelId = model.id;
      }
    }

    // Resolve skills
    const skills = agent.skillRefs
      .map((ref) => skillIdMap.get(ref))
      .filter((id): id is string => id !== undefined)
      .map((id) => ({ id }));

    const entity = agentRepo.create({
      name,
      description: agent.description,
      systemPrompt: agent.systemPrompt,
      temperature: agent.temperature,
      maxTokens: agent.maxTokens,
      topP: agent.topP,
      presencePenalty: agent.presencePenalty,
      frequencyPenalty: agent.frequencyPenalty,
      model: modelId ? { id: modelId } : null,
      skills,
    } as Partial<AgentEntity>) as AgentEntity;
    const saved = await agentRepo.save(entity);

    // Create tool permissions
    for (const toolRef of agent.toolRefs) {
      const tool = await this.toolRepository.findOne({ where: { name: toolRef.toolName } });
      if (tool) {
        const permission = permissionRepo.create({
          agentId: saved.id,
          toolId: tool.id,
          needsApproval: toolRef.needsApproval,
        });
        await permissionRepo.save(permission);
      }
    }

    return saved.id;
  }

  private async importCommand(command: PackageCommand, agentIdMap: Map<string, string>, manager: EntityManager): Promise<string> {
    const commandRepo = manager.getRepository(CommandEntity);

    const agentId = agentIdMap.get(command.agentRef);
    if (!agentId) throw new Error(`Agent '${command.agentRef}' not found in import map`);

    const entity = commandRepo.create({
      name: command.name,
      description: command.description,
      inputTemplate: command.inputTemplate,
      agent: { id: agentId },
    } as Partial<CommandEntity>) as CommandEntity;
    const saved = await commandRepo.save(entity);
    return saved.id;
  }

  private async importAgency(agency: PackageAgency, agentIdMap: Map<string, string>, manager: EntityManager): Promise<string> {
    const agencyRepo = manager.getRepository(AgencyEntity);
    const stepRepo = manager.getRepository(StepEntity);

    const entity = agencyRepo.create({
      name: agency.name,
      description: agency.description,
      outputFormat: agency.outputFormat,
      enableDirectChat: agency.enableDirectChat,
    });
    const savedAgency = await agencyRepo.save(entity);

    const stepIdMap = new Map<string, string>();

    // First pass: create all steps
    for (const step of agency.steps) {
      await this.importStep(step, savedAgency.id, agentIdMap, stepIdMap, manager);
    }

    // Second pass: resolve returnToStepRef
    for (const step of agency.steps) {
      if (step.returnToStepRef) {
        const stepId = stepIdMap.get(step.name);
        const returnToId = stepIdMap.get(step.returnToStepRef);
        if (stepId && returnToId) {
          // biome-ignore lint/suspicious/noExplicitAny: TypeORM deep partial type mismatch for relation update
          await stepRepo.update(stepId, { returnToStep: { id: returnToId } } as any);
        }
      }
    }

    return savedAgency.id;
  }

  private async importStep(
    step: PackageStep,
    agencyId: string,
    agentIdMap: Map<string, string>,
    stepIdMap: Map<string, string>,
    manager: EntityManager,
    parentId?: string,
  ): Promise<string> {
    const stepRepo = manager.getRepository(StepEntity);

    let subAgencyId: string | null = null;
    if (step.subAgency) {
      subAgencyId = await this.importAgency(step.subAgency, agentIdMap, manager);
    }

    const agentId = step.agentRef ? (agentIdMap.get(step.agentRef) ?? null) : null;

    const entity = stepRepo.create({
      name: step.name,
      description: step.description,
      order: step.order,
      isQualityGate: step.isQualityGate,
      maxRetries: step.maxRetries,
      numberOfReexecutions: step.numberOfReexecutions,
      agency: { id: agencyId },
      agent: agentId ? { id: agentId } : null,
      subAgency: subAgencyId ? { id: subAgencyId } : null,
      parent: parentId ? { id: parentId } : null,
    } as Partial<StepEntity>) as StepEntity;
    const saved = await stepRepo.save(entity);
    stepIdMap.set(step.name, saved.id);

    for (const child of step.parallelChildren) {
      await this.importStep(child, agencyId, agentIdMap, stepIdMap, manager, saved.id);
    }

    return saved.id;
  }

  // biome-ignore lint/suspicious/noExplicitAny: generic repo shape for name-uniqueness probe across entity types
  private async resolveUniqueName(name: string, repo: { findOne: (opts: any) => Promise<any> }): Promise<string> {
    const existing = await repo.findOne({ where: { name } });
    if (!existing) return name;

    let suffix = 1;
    let candidate = `${name} (imported)`;
    while (await repo.findOne({ where: { name: candidate } })) {
      suffix++;
      candidate = `${name} (imported ${suffix})`;
    }
    return candidate;
  }
}
