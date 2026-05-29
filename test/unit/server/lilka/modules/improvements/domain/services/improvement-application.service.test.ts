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
    { execute: async () => ({ id: 'agent-1', systemPrompt: 'old prompt' }), ...overrides.queryAgent } as any,
    { execute: async (_id: string, data: any) => ({ id: 'agent-1', systemPrompt: data.systemPrompt }), ...overrides.updateAgent } as any,
    { findById: async () => ({ id: 'file-1', path: 'SKILL.md', content: 'old skill' }), ...overrides.skillFileRepository } as any,
    { execute: async (data: any) => ({ id: data.id, path: 'SKILL.md', content: data.content }), ...overrides.updateSkillFile } as any,
    { execute: async (data: any) => ({ id: 'memory-1', ...data }), ...overrides.createMemory } as any,
    { execute: async (data: any) => ({ id: data.id, title: data.title, content: data.content }), ...overrides.updateMemory } as any,
    {
      findMemoryById: async () => ({
        id: 'memory-1',
        scopeType: MemoryScopeType.PROJECT,
        scopeId: '00000000-0000-0000-0000-000000000001',
        title: 'Old decision',
        content: 'Old content',
        active: true,
      }),
      ...overrides.memoryRepository,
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
      updateSkillFile: {
        execute: async (data: any) => {
          updatedContent = data.content;
          return { id: data.id, path: 'SKILL.md', content: data.content };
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

  it('creates memory entries when memory proposal has no target id', async () => {
    const { service, revisions } = makeService();

    await service.apply(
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
    );

    expect(revisions[0].afterSnapshot.title).toBe('Decision');
    expect(revisions[0].targetId).toBe('memory-1');
  });

  it('updates memory entries with full before and after snapshots', async () => {
    const { service, revisions } = makeService({
      updateMemory: {
        execute: async (data: any) => ({
          id: data.id,
          scopeType: MemoryScopeType.PROJECT,
          scopeId: '00000000-0000-0000-0000-000000000001',
          title: data.title,
          content: data.content,
          tags: ['qa'],
          metadata: { source: 'test' },
          active: true,
        }),
      },
    });

    await service.apply(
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
    );

    expect(revisions[0].beforeSnapshot.title).toBe('Old decision');
    expect(revisions[0].beforeSnapshot.content).toBe('Old content');
    expect(revisions[0].afterSnapshot.title).toBe('New decision');
    expect(revisions[0].afterSnapshot.content).toBe('New content');
  });
});
