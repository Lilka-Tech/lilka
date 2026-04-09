import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createTestApp, modules } from '../setup';
import type { INestApplication } from '@nestjs/common';
import { PackageExportService } from '@/server/modules/lilka/packages/domain/services/package-export.service';
import { PackageImportService } from '@/server/modules/lilka/packages/domain/services/package-import.service';
import { PackageValidatorService } from '@/server/modules/lilka/packages/domain/services/package-validator.service';
import { AgencyEntity } from '@/server/modules/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/modules/lilka/agents/domain/entities/agent.entity';
import { SkillEntity } from '@/server/modules/lilka/skills/domain/entities/skill.entity';
import { StepEntity } from '@/server/modules/lilka/steps/domain/entities/step.entity';
import { Repository } from 'typeorm';

let app: INestApplication;
let exportService: PackageExportService;
let importService: PackageImportService;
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

  exportService = app.get(PackageExportService);
  importService = app.get(PackageImportService);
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

    const pkg = await exportService.exportSkill(savedSkill.id);
    expect(pkg.type).toBe('skill');
    expect(pkg.skill!.name).toBe('Roundtrip Skill');

    const validation = await validatorService.validate(pkg);
    expect(validation.valid).toBe(true);

    const result = await importService.importPackage(pkg);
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
      skills: [savedSkill],
    });
    const savedAgent = await agentRepo.save(agent);

    const pkg = await exportService.exportAgent(savedAgent.id);
    expect(pkg.type).toBe('agent');
    expect(pkg.agent!.skillRefs).toContain('Agent Dep Skill');

    const result = await importService.importPackage(pkg);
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
      outputFormat: 'md',
      enableDirectChat: false,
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

    const pkg = await exportService.exportAgency(savedAgency.id);
    expect(pkg.type).toBe('agency');
    expect(pkg.agency!.steps).toHaveLength(1);
    expect(pkg.agents).toHaveLength(1);

    const result = await importService.importPackage(pkg);
    expect(result.createdIds.agencies).toHaveLength(1);
    expect(result.createdIds.agents).toHaveLength(1);

    const importedAgency = await agencyRepo.findOne({
      where: { id: result.createdIds.agencies[0] },
      relations: ['steps', 'steps.agent'],
    });
    expect(importedAgency).not.toBeNull();
    expect(importedAgency!.steps).toHaveLength(1);
    expect(importedAgency!.steps[0].agent).toBeDefined();
  });
});
