import { describe, expect, it } from 'bun:test';
import { ImprovementApplicationService } from '@/server/lilka/improvements/domain/services/improvement-application.service';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

function makeService(overrides: Record<string, any> = {}) {
  const revisions: any[] = [];
  const repository: any = {
    createRevision: async (data: any) => {
      revisions.push(data);
      return { id: 'r-1', ...data };
    },
    updateProposalStatus: async (_id: string, status: ImprovementProposalStatus) => ({ id: 'p-1', status }),
    ...overrides.repository,
  };
  const service = new ImprovementApplicationService(
    repository,
    {
      queryById: async () => ({ id: 'agent-1', systemPrompt: 'old prompt' }),
      updateSystemPrompt: async (_id: string, systemPrompt: string) => ({ id: 'agent-1', systemPrompt }),
      ...overrides.agentTargets,
    } as any,
    {
      queryById: async () => ({
        id: 'agency-1',
        name: 'Build agency',
        description: 'Old flow',
        steps: [{ id: 'step-1', name: 'Build', order: 0, agentId: 'agent-1', isQualityGate: false }],
      }),
      updateFlow: async (id: string, data: any) => ({
        id,
        name: data.name ?? 'Build agency',
        description: data.description ?? 'Updated flow',
        steps: data.steps,
      }),
      ...overrides.agencyTargets,
    } as any,
    {
      create: async (data: any) => ({
        id: 'skill-1',
        name: data.name,
        description: data.description,
        files: data.files.map((file: any, index: number) => ({ id: `skill-file-${index + 1}`, ...file })),
      }),
      ...overrides.skillTargets,
    } as any,
    {
      findById: async () => ({ id: 'file-1', path: 'SKILL.md', content: 'old skill' }),
      updateContent: async (id: string, content: string) => ({ id, path: 'SKILL.md', content }),
      ...overrides.skillFileTargets,
    } as any,
  );
  return { service, revisions };
}

describe('ImprovementApplicationService', () => {
  it('applies agent prompt changes and records a revision', async () => {
    const { service, revisions } = makeService();
    const result = await service.apply(
      {
        id: 'p-1',
        scopeType: MemoryScopeType.AGENT,
        scopeId: 'agent-1',
        targetType: ImprovementTargetType.AGENT_PROMPT,
        targetId: 'agent-1',
        title: 'Prompt',
        rationale: 'Feedback',
        proposedChange: { systemPrompt: 'new prompt' },
        status: ImprovementProposalStatus.PENDING_REVIEW,
      } as any,
      'auto',
    );

    expect(result.status).toBe(ImprovementProposalStatus.APPLIED);
    expect(revisions[0].beforeSnapshot.systemPrompt).toBe('old prompt');
    expect(revisions[0].afterSnapshot.systemPrompt).toBe('new prompt');
  });

  it('applies skill file changes through the skill file use case', async () => {
    let updatedContent = '';
    const { service, revisions } = makeService({
      skillFileTargets: {
        updateContent: async (id: string, content: string) => {
          updatedContent = content;
          return { id, path: 'SKILL.md', content };
        },
      },
    });

    await service.apply(
      {
        id: 'p-1',
        scopeType: MemoryScopeType.SKILL,
        scopeId: 'skill-1',
        targetType: ImprovementTargetType.SKILL_FILE,
        targetId: 'file-1',
        title: 'Skill',
        rationale: 'Feedback',
        proposedChange: { content: 'new skill' },
        status: ImprovementProposalStatus.PENDING_REVIEW,
      } as any,
      'auto',
    );

    expect(updatedContent).toBe('new skill');
    expect(revisions[0].targetType).toBe(ImprovementTargetType.SKILL_FILE);
  });

  it('creates new skills and records the created skill id in the revision', async () => {
    let createdSkill: any;
    const { service, revisions } = makeService({
      skillTargets: {
        create: async (data: any) => {
          createdSkill = data;
          return {
            id: 'skill-1',
            name: data.name,
            description: data.description,
            files: [{ id: 'skill-file-1', path: 'SKILL.md', content: data.files[0].content }],
          };
        },
      },
    });

    await service.apply(
      {
        id: 'p-1',
        scopeType: MemoryScopeType.PROJECT,
        scopeId: '00000000-0000-0000-0000-000000000001',
        targetType: ImprovementTargetType.SKILL,
        targetId: null,
        title: 'Create implementation workflow skill',
        rationale: 'Feedback',
        proposedChange: {
          name: 'Repo implementation workflow',
          description: 'Use when implementing code changes in the current repository.',
          files: [{ path: 'SKILL.md', content: '# Repo implementation workflow\n\nRead files first and validate focused changes.' }],
        },
        status: ImprovementProposalStatus.PENDING_REVIEW,
      } as any,
      'auto',
    );

    expect(createdSkill.name).toBe('Repo implementation workflow');
    expect(revisions[0].beforeSnapshot).toBeNull();
    expect(revisions[0].targetType).toBe(ImprovementTargetType.SKILL);
    expect(revisions[0].targetId).toBe('skill-1');
    expect(revisions[0].afterSnapshot.files[0].path).toBe('SKILL.md');
  });

  it('applies agency flow changes and records before and after steps', async () => {
    let updatedFlow: any;
    const { service, revisions } = makeService({
      agencyTargets: {
        updateFlow: async (id: string, data: any) => {
          updatedFlow = data;
          return {
            id,
            name: data.name,
            description: data.description,
            steps: data.steps,
          };
        },
      },
    });

    await service.apply(
      {
        id: 'p-1',
        scopeType: MemoryScopeType.AGENCY,
        scopeId: 'agency-1',
        targetType: ImprovementTargetType.AGENCY,
        targetId: 'agency-1',
        title: 'Add agency quality gate',
        rationale: 'Feedback',
        proposedChange: {
          name: 'Build agency',
          description: 'Builds and checks changes.',
          steps: [
            { key: 'build', name: 'Build', order: 0, agentId: 'agent-1', isQualityGate: false },
            { key: 'qa', name: 'QA', order: 1, agentId: 'agent-2', isQualityGate: true, returnToStepKey: 'build', maxRetries: 2 },
          ],
        },
        status: ImprovementProposalStatus.PENDING_REVIEW,
      } as any,
      'user',
    );

    expect(updatedFlow.steps).toHaveLength(2);
    expect(revisions[0].beforeSnapshot.steps[0].name).toBe('Build');
    expect(revisions[0].afterSnapshot.steps[1].isQualityGate).toBe(true);
    expect(revisions[0].targetType).toBe(ImprovementTargetType.AGENCY);
  });

  it('rejects memory proposal application because memories are owned by Memory Manager', async () => {
    const { service } = makeService();

    await expect(
      service.apply(
        {
          id: 'p-1',
          scopeType: MemoryScopeType.PROJECT,
          scopeId: '00000000-0000-0000-0000-000000000001',
          targetType: ImprovementTargetType.MEMORY,
          targetId: null,
          title: 'Memory',
          rationale: 'Feedback',
          proposedChange: { title: 'Decision', content: 'Use backend first.' },
          status: ImprovementProposalStatus.PENDING_REVIEW,
        } as any,
        'auto',
      ),
    ).rejects.toThrow('Unsupported improvement target: memory');
  });

  it('rejects memory updates because memories are owned by Memory Manager', async () => {
    const { service } = makeService();

    await expect(
      service.apply(
        {
          id: 'p-1',
          scopeType: MemoryScopeType.PROJECT,
          scopeId: '00000000-0000-0000-0000-000000000001',
          targetType: ImprovementTargetType.MEMORY,
          targetId: 'memory-1',
          title: 'Memory',
          rationale: 'Feedback',
          proposedChange: { title: 'New decision', content: 'New content' },
          status: ImprovementProposalStatus.PENDING_REVIEW,
        } as any,
        'auto',
      ),
    ).rejects.toThrow('Unsupported improvement target: memory');
  });
});
