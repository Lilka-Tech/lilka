import { describe, expect, it } from 'bun:test';
import { LilkaPackageSchema } from '@/server/marketplace/packages/inbound/dtos/package.dtos';

describe('LilkaPackageSchema', () => {
  const validSkillPackage = {
    version: '1.0',
    type: 'skill',
    exportedAt: new Date('2026-04-03T00:00:00.000Z'),
    skill: {
      name: 'Test Skill',
      description: 'A test skill',
      groupName: null,
      files: [{ path: 'SKILL.md', content: '# Test' }],
    },
    agents: [],
    skills: [],
    commands: [],
  };

  const validAgentPackage = {
    version: '1.0',
    type: 'agent',
    exportedAt: new Date('2026-04-03T00:00:00.000Z'),
    agent: {
      name: 'Test Agent',
      description: 'A test agent',
      systemPrompt: 'You are a test agent',
      temperature: 0.7,
      maxTokens: null,
      topP: null,
      presencePenalty: null,
      frequencyPenalty: null,
      modelRef: { providerName: 'openai', modelName: 'gpt-4o' },
      toolRefs: [{ toolName: 'read_file', needsApproval: false }],
      skillRefs: ['Test Skill'],
    },
    agents: [],
    skills: [
      {
        name: 'Test Skill',
        description: 'A test skill',
        groupName: null,
        files: [{ path: 'SKILL.md', content: '# Test' }],
      },
    ],
    commands: [],
  };

  const validAgencyPackage = {
    version: '1.0',
    type: 'agency',
    exportedAt: new Date('2026-04-03T00:00:00.000Z'),
    agency: {
      name: 'Test Agency',
      description: 'A test agency',
      outputFormat: 'md',
      enableDirectChat: false,
      steps: [
        {
          name: 'Step 1',
          description: 'First step',
          order: 0,
          isQualityGate: false,
          maxRetries: 3,
          numberOfReexecutions: null,
          returnToStepRef: null,
          parentRef: null,
          agentRef: 'Test Agent',
          subAgency: null,
          parallelChildren: [],
        },
      ],
    },
    agents: [
      {
        name: 'Test Agent',
        description: 'A test agent',
        systemPrompt: 'You are a test agent',
        temperature: 0.7,
        maxTokens: null,
        topP: null,
        presencePenalty: null,
        frequencyPenalty: null,
        modelRef: { providerName: 'openai', modelName: 'gpt-4o' },
        toolRefs: [],
        skillRefs: [],
      },
    ],
    skills: [],
    commands: [],
  };

  it('validates a valid skill package', () => {
    const result = LilkaPackageSchema.safeParse(validSkillPackage);
    expect(result.success).toBe(true);
  });

  it('validates a valid agent package', () => {
    const result = LilkaPackageSchema.safeParse(validAgentPackage);
    expect(result.success).toBe(true);
  });

  it('validates a valid agency package', () => {
    const result = LilkaPackageSchema.safeParse(validAgencyPackage);
    expect(result.success).toBe(true);
  });

  it('rejects missing version', () => {
    const { version, ...noVersion } = validSkillPackage;
    const result = LilkaPackageSchema.safeParse(noVersion);
    expect(result.success).toBe(false);
  });

  it('rejects invalid type', () => {
    const result = LilkaPackageSchema.safeParse({ ...validSkillPackage, type: 'invalid' });
    expect(result.success).toBe(false);
  });

  it('rejects missing root entity for type', () => {
    const { skill, ...noSkill } = validSkillPackage;
    const result = LilkaPackageSchema.safeParse(noSkill);
    expect(result.success).toBe(false);
  });

  it('validates nested sub-agency in steps', () => {
    const withSubAgency = {
      ...validAgencyPackage,
      agency: {
        ...validAgencyPackage.agency,
        steps: [
          {
            name: 'Delegating Step',
            description: 'Delegates to sub-agency',
            order: 0,
            isQualityGate: false,
            maxRetries: 3,
            numberOfReexecutions: null,
            returnToStepRef: null,
            parentRef: null,
            agentRef: null,
            subAgency: {
              name: 'Sub Agency',
              description: 'A nested agency',
              outputFormat: 'md',
              enableDirectChat: false,
              steps: [],
            },
            parallelChildren: [],
          },
        ],
      },
    };
    const result = LilkaPackageSchema.safeParse(withSubAgency);
    expect(result.success).toBe(true);
  });
});
