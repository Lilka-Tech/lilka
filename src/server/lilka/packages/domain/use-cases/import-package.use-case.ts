import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { DataSource, type EntityManager } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentToolPermissionEntity } from '@/server/lilka/agents/domain/entities/agent-tool-permission.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { PackageImportMapperContract } from '../contracts/package-import-mapper.contract';
import { PackageRepository } from '../repositories/package.repository';
import { NameResolverService } from '../services/name-resolver.service';
import { PackageValidatorService } from '../services/package-validator.service';
import type { LilkaPackage, PackageAgency, PackageAgent, PackageCommand, PackageImportResult, PackageSkill, PackageStep } from '../types/package.types';

@Injectable()
export class ImportPackageUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly dataSource: DataSource,
    private readonly validator: PackageValidatorService,
    private readonly packagesRepository: PackageRepository,
    private readonly packageImportMapper: PackageImportMapperContract,
    private readonly nameResolver: NameResolverService,
  ) {}

  async execute(pkg: LilkaPackage): Promise<PackageImportResult> {
    this.logger.info(`input=${JSON.stringify({ type: pkg.type })}`);
    try {
      const validation = await this.validator.validate(pkg);
      if (!validation.valid) {
        this.logger.error(`error=Package validation failed: ${validation.errors.join('; ')}`);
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

        const allSkills = [...pkg.skills];
        if (pkg.type === 'skill' && pkg.skill) allSkills.push(pkg.skill);

        for (const skill of allSkills) {
          const id = await this.importSkill(skill, manager);
          skillIdMap.set(skill.name, id);
          createdIds.skills.push(id);
        }

        const allAgents = [...pkg.agents];
        if (pkg.type === 'agent' && pkg.agent) allAgents.push(pkg.agent);

        for (const agent of allAgents) {
          const id = await this.importAgent(agent, skillIdMap, manager);
          agentIdMap.set(agent.name, id);
          createdIds.agents.push(id);
        }

        for (const command of pkg.commands) {
          const id = await this.importCommand(command, agentIdMap, manager);
          createdIds.commands.push(id);
        }

        if (pkg.type === 'agency' && pkg.agency) {
          const id = await this.importAgency(pkg.agency, agentIdMap, manager);
          createdIds.agencies.push(id);
        }
      });

      const result = { createdIds, warnings };
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private async importSkill(skill: PackageSkill, manager: EntityManager): Promise<string> {
    const skillRepo = manager.getRepository(SkillEntity);
    const skillFileRepo = manager.getRepository(SkillFileEntity);
    const skillGroupRepo = manager.getRepository(SkillGroupEntity);

    const name = await this.nameResolver.resolveUniqueName(skill.name, skillRepo);

    let groupId: string | null = null;
    if (skill.groupName) {
      let group = await skillGroupRepo.findOne({ where: { name: skill.groupName } });
      if (!group) {
        group = skillGroupRepo.create({ name: skill.groupName });
        group = await skillGroupRepo.save(group);
      }
      groupId = group.id;
    }

    const entity = skillRepo.create(this.packageImportMapper.toSkillCreatePayload(skill, { name, groupId }));
    const saved = await skillRepo.save(entity);

    for (const file of skill.files) {
      const fileEntity = skillFileRepo.create(this.packageImportMapper.toSkillFileCreatePayload(file, saved.id));
      await skillFileRepo.save(fileEntity);
    }

    return saved.id;
  }

  private async importAgent(agent: PackageAgent, skillIdMap: Map<string, string>, manager: EntityManager): Promise<string> {
    const agentRepo = manager.getRepository(AgentEntity);
    const permissionRepo = manager.getRepository(AgentToolPermissionEntity);

    const name = await this.nameResolver.resolveUniqueName(agent.name, agentRepo);

    let modelId: string | null = null;
    if (agent.modelRef) {
      const model = await this.packagesRepository.findModelByNameWithProvider(agent.modelRef.modelName);
      if (model && model.provider.name === agent.modelRef.providerName) {
        modelId = model.id;
      }
    }

    const skillIds = agent.skillRefs.map((ref) => skillIdMap.get(ref)).filter((id): id is string => id !== undefined);

    const entity = agentRepo.create(this.packageImportMapper.toAgentCreatePayload(agent, { name, modelId, skillIds }));
    const saved = await agentRepo.save(entity);

    for (const toolRef of agent.toolRefs) {
      const tool = await this.packagesRepository.findToolByName(toolRef.toolName);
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

    const entity = commandRepo.create(this.packageImportMapper.toCommandCreatePayload(command, agentId));
    const saved = await commandRepo.save(entity);
    return saved.id;
  }

  private async importAgency(agency: PackageAgency, agentIdMap: Map<string, string>, manager: EntityManager): Promise<string> {
    const agencyRepo = manager.getRepository(AgencyEntity);
    const stepRepo = manager.getRepository(StepEntity);

    const entity = agencyRepo.create(this.packageImportMapper.toAgencyCreatePayload(agency));
    const savedAgency = await agencyRepo.save(entity);

    const stepIdMap = new Map<string, string>();

    for (const step of agency.steps) {
      await this.importStep(step, savedAgency.id, agentIdMap, stepIdMap, manager);
    }

    for (const step of agency.steps) {
      if (step.returnToStepRef) {
        const stepId = stepIdMap.get(step.name);
        const returnToId = stepIdMap.get(step.returnToStepRef);
        if (stepId && returnToId) {
          await stepRepo.update(stepId, { returnToStepId: returnToId });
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

    const entity = stepRepo.create(
      this.packageImportMapper.toStepCreatePayload(step, {
        agencyId,
        agentId,
        subAgencyId,
        parentId: parentId ?? null,
      }),
    );
    const saved = await stepRepo.save(entity);
    stepIdMap.set(step.name, saved.id);

    for (const child of step.parallelChildren) {
      await this.importStep(child, agencyId, agentIdMap, stepIdMap, manager, saved.id);
    }

    return saved.id;
  }
}
