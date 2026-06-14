import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { PackageValidatorService } from '@/server/lilka/packages/domain/services/package-validator.service';
import { ExportAgencyUseCase } from '@/server/lilka/packages/domain/use-cases/export-agency.use-case';
import { ExportAgentUseCase } from '@/server/lilka/packages/domain/use-cases/export-agent.use-case';
import { ExportSkillUseCase } from '@/server/lilka/packages/domain/use-cases/export-skill.use-case';
import { ImportPackageUseCase } from '@/server/lilka/packages/domain/use-cases/import-package.use-case';
import { AgentCapabilityBindingEntity } from '@/server/lilka/project-capabilities/domain/entities/agent-capability-binding.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { AgentCapabilityBindingSourceKind } from '@/server/shared/enums/capabilities/agent-capability-binding-source-kind.enum';
import { createTestApp, modules } from '../setup';

let app: INestApplication;
let exportAgencyUseCase: ExportAgencyUseCase;
let exportAgentUseCase: ExportAgentUseCase;
let exportSkillUseCase: ExportSkillUseCase;
let importPackageUseCase: ImportPackageUseCase;
let validatorService: PackageValidatorService;
let agencyRepo: Repository<AgencyEntity>;
let agentRepo: Repository<AgentEntity>;
let skillRepo: Repository<SkillEntity>;
let stepRepo: Repository<StepEntity>;
beforeAll(async () => {
  ({ app } = await createTestApp([
    modules.packages,
    modules.agencies,
    modules.agents,
    modules.skills,
    modules.steps,
    modules.commands,
    modules.tools,
    modules.models,
    modules.providers,
  ]));

  exportAgencyUseCase = app.get(ExportAgencyUseCase);
  exportAgentUseCase = app.get(ExportAgentUseCase);
  exportSkillUseCase = app.get(ExportSkillUseCase);
  importPackageUseCase = app.get(ImportPackageUseCase);
  validatorService = app.get(PackageValidatorService);
  agencyRepo = app.get('AgencyEntityRepository');
  agentRepo = app.get('AgentEntityRepository');
  skillRepo = app.get('SkillEntityRepository');
  stepRepo = app.get('StepEntityRepository');
});

afterAll(async () => {
  await app.close();
});

describe('Package Roundtrip', () => {
  it('exports and imports a skill', async () => {
    const skill = skillRepo.create({
      name: 'Roundtrip Skill',
      description: 'Test skill',
    });
    const savedSkill = await skillRepo.save(skill);

    const pkg = await exportSkillUseCase.execute(savedSkill.id);
    expect(pkg.type).toBe('skill');
    expect(pkg.skill!.name).toBe('Roundtrip Skill');

    const validation = await validatorService.validate(pkg);
    expect(validation.valid).toBe(true);

    const result = await importPackageUseCase.execute(pkg);
    expect(result.createdIds.skills).toHaveLength(1);

    const imported = await skillRepo.findOne({
      where: { id: result.createdIds.skills[0] },
    });
    expect(imported).not.toBeNull();
    expect(imported!.name).toBe('Roundtrip Skill (imported)');
  });

  it('exports and imports an agent with skills', async () => {
    const skill = skillRepo.create({
      name: 'Agent Dep Skill',
      description: 'Dependency',
    });
    const savedSkill = await skillRepo.save(skill);

    const agent = agentRepo.create({
      name: 'Roundtrip Agent',
      description: 'Test agent',
      systemPrompt: 'You help',
    });
    const savedAgent = await agentRepo.save(agent);
    const bindingRepo = app.get('AgentCapabilityBindingEntityRepository') as Repository<AgentCapabilityBindingEntity>;
    await bindingRepo.save(
      bindingRepo.create({
        agentId: savedAgent.id,
        sourceKind: AgentCapabilityBindingSourceKind.LOCAL_SKILL,
        localSkillId: savedSkill.id,
      }),
    );

    const pkg = await exportAgentUseCase.execute(savedAgent.id);
    expect(pkg.type).toBe('agent');
    expect(pkg.agent!.skillRefs).toContain('Agent Dep Skill');

    const result = await importPackageUseCase.execute(pkg);
    expect(result.createdIds.agents).toHaveLength(1);
    expect(result.createdIds.skills).toHaveLength(1);
  });

  it('exports and imports an agency with steps and agents', async () => {
    const agent = agentRepo.create({
      name: 'Agency Agent',
      description: 'Agent for agency',
      systemPrompt: 'You work in an agency',
    });
    const savedAgent = await agentRepo.save(agent);

    const agency = agencyRepo.create({
      name: 'Roundtrip Agency',
      description: 'Test agency',
      outputFormat: 'md' as any,
    });
    const savedAgency = await agencyRepo.save(agency);

    const step = stepRepo.create({
      name: 'Step 1',
      description: 'First step',
      order: 0,
      agency: { id: savedAgency.id },
      agent: { id: savedAgent.id },
    } as any);
    await stepRepo.save(step);

    const pkg = await exportAgencyUseCase.execute(savedAgency.id);
    expect(pkg.type).toBe('agency');
    expect(pkg.agency!.steps).toHaveLength(1);
    expect(pkg.agents).toHaveLength(1);

    const result = await importPackageUseCase.execute(pkg);
    expect(result.createdIds.agencies).toHaveLength(1);
    expect(result.createdIds.agents).toHaveLength(1);

    const importedAgency = await agencyRepo.findOne({
      where: { id: result.createdIds.agencies[0] } as any,
    });
    expect(importedAgency).not.toBeNull();
    const importedSteps = await stepRepo.find({
      where: { agencyId: importedAgency!.id },
      relations: ['agent'],
    });
    expect(importedSteps).toHaveLength(1);
    expect(importedSteps[0].agent).toBeDefined();
  });
});
