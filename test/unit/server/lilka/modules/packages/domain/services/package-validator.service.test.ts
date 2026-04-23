import { describe, expect, it } from 'bun:test';
import { PackageValidatorService } from '@/server/lilka/packages/domain/services/package-validator.service';
import type { LilkaPackage } from '@/server/lilka/packages/domain/types/package.types';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function makeValidAgencyPackage(): LilkaPackage {
  return {
    manifestVersion: '1.0',
    semver: '1.0.0',
    entrypoint: { kind: 'flow', name: 'Test' },
    type: 'agency',
    exportedAt: new Date(),
    agency: {
      name: 'Test',
      description: 'Test',
      outputFormat: 'md',
      enableDirectChat: false,
      steps: [
        {
          name: 'Step 1',
          description: null,
          order: 0,
          isQualityGate: false,
          maxRetries: 3,
          numberOfReexecutions: null,
          returnToStepRef: null,
          parentRef: null,
          agentRef: 'Agent A',
          subAgency: null,
          parallelChildren: [],
        },
      ],
    },
    agents: [
      {
        name: 'Agent A',
        description: 'An agent',
        systemPrompt: 'Hello',
        temperature: null,
        maxTokens: null,
        topP: null,
        presencePenalty: null,
        frequencyPenalty: null,
        modelRef: { providerName: 'openai', modelName: 'gpt-4o' },
        toolRefs: [{ toolName: 'read_file' }],
        skillRefs: ['Skill A'],
      },
    ],
    skills: [{ name: 'Skill A', description: 'A skill', groupName: null, files: [] }],
    commands: [],
  };
}

const mockPackageResource = {
  findAgencyForExport: async () => null,
  findAgentForExport: async () => null,
  findSkillForExport: async () => null,
  findCommandsByAgentNames: async () => [],
  findModelByNameWithProvider: async (name: string) => {
    if (name === 'gpt-4o') return { id: 'model-1', provider: { name: 'openai' } };
    return null;
  },
  findToolByName: async (name: string) => {
    if (name === 'read_file') return { id: 'tool-1', name };
    return null;
  },
} as any;

describe('PackageValidatorService', () => {
  it('validates a correct package with no issues', async () => {
    const service = new PackageValidatorService(createPinoLoggerMock() as any, mockPackageResource);
    const result = await service.validate(makeValidAgencyPackage());
    expect(result.valid).toBe(true);
    expect(result.compatible).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.warnings).toHaveLength(0);
  });

  it('reports error for broken agentRef', async () => {
    const service = new PackageValidatorService(createPinoLoggerMock() as any, mockPackageResource);
    const pkg = makeValidAgencyPackage();
    pkg.agency!.steps[0].agentRef = 'NonExistent';
    const result = await service.validate(pkg);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain('NonExistent');
  });

  it('reports error for broken skillRef', async () => {
    const service = new PackageValidatorService(createPinoLoggerMock() as any, mockPackageResource);
    const pkg = makeValidAgencyPackage();
    pkg.agents[0].skillRefs = ['NonExistent'];
    const result = await service.validate(pkg);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain('NonExistent');
  });

  it('reports warning for missing model', async () => {
    const service = new PackageValidatorService(createPinoLoggerMock() as any, mockPackageResource);
    const pkg = makeValidAgencyPackage();
    pkg.agents[0].modelRef = { providerName: 'anthropic', modelName: 'claude-unknown' };
    const result = await service.validate(pkg);
    expect(result.valid).toBe(true);
    expect(result.compatible).toBe(false);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain('claude-unknown');
  });

  it('reports warning for missing tool', async () => {
    const service = new PackageValidatorService(createPinoLoggerMock() as any, mockPackageResource);
    const pkg = makeValidAgencyPackage();
    pkg.agents[0].toolRefs = [{ toolName: 'unknown_tool' }];
    const result = await service.validate(pkg);
    expect(result.valid).toBe(true);
    expect(result.compatible).toBe(false);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain('unknown_tool');
  });

  it('reports error for broken returnToStepRef', async () => {
    const service = new PackageValidatorService(createPinoLoggerMock() as any, mockPackageResource);
    const pkg = makeValidAgencyPackage();
    pkg.agency!.steps[0].returnToStepRef = 'NonExistent Step';
    const result = await service.validate(pkg);
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('NonExistent Step');
  });
});
