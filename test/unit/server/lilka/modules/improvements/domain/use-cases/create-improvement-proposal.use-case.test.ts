import { describe, expect, it, mock } from 'bun:test';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';

const projectScope = { assertAllowed: async () => undefined } as any;

const PROPOSAL_ID = '550e8400-e29b-41d4-a716-446655440050';

const baseProposal = {
  id: PROPOSAL_ID,
  targetType: ImprovementTargetType.AGENT_PROMPT,
  targetId: 'agent-1',
  targetName: 'Coder',
  projectId: 'project-1',
  title: 'Improve agent prompt',
  rationale: 'Evidence from last conversation',
  proposedChange: { systemPrompt: 'new prompt' },
  validationPlan: null,
  riskAssessment: null,
  status: ImprovementProposalStatus.PENDING,
  source: 'human',
  metadata: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('CreateImprovementProposalUseCase', () => {
  it('creates a proposal and does not auto-apply when prefs are off', async () => {
    const repository = { create: mock(async () => baseProposal) } as any;
    const createNotification = { execute: mock(async () => null) } as any;
    const getPrefs = { execute: mock(async () => ({ autoApplyImprovementProposals: false })) } as any;
    const applyUseCase = { execute: mock(async () => ({})) } as any;
    const approvalPolicy = { canAutoApply: mock(async () => true) } as any;

    const useCase = new CreateImprovementProposalUseCase(repository, createNotification, getPrefs, applyUseCase, approvalPolicy, undefined, projectScope);
    const result = await useCase.execute({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      title: 'Improve agent prompt',
      projectId: 'project-1',
      source: 'human',
    });

    expect(result).toEqual(baseProposal);
    expect(applyUseCase.execute).not.toHaveBeenCalled();
    expect(approvalPolicy.canAutoApply).toHaveBeenCalledWith('project-1');
  });

  it('auto-applies when prefs are on and policy allows', async () => {
    const appliedProposal = { ...baseProposal, status: ImprovementProposalStatus.APPLIED };
    const repository = { create: mock(async () => baseProposal) } as any;
    const createNotification = { execute: mock(async () => null) } as any;
    const getPrefs = { execute: mock(async () => ({ autoApplyImprovementProposals: true })) } as any;
    const applyUseCase = { execute: mock(async () => ({ proposal: appliedProposal, applyResult: { summary: 'done' } })) } as any;
    const approvalPolicy = { canAutoApply: mock(async () => true) } as any;

    const useCase = new CreateImprovementProposalUseCase(repository, createNotification, getPrefs, applyUseCase, approvalPolicy, undefined, projectScope);
    const result = await useCase.execute({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      title: 'Improve agent prompt',
      projectId: 'project-1',
      source: 'human',
    });

    expect(result.status).toBe(ImprovementProposalStatus.APPLIED);
    expect(applyUseCase.execute).toHaveBeenCalledWith(PROPOSAL_ID);
  });

  it('does NOT auto-apply when policy denies, and sends awaiting-approval notification', async () => {
    const repository = { create: mock(async () => baseProposal) } as any;
    const notifications: Array<{ type: string }> = [];
    const createNotification = {
      execute: mock(async (data: any) => {
        notifications.push(data);
        return null;
      }),
    } as any;
    const getPrefs = { execute: mock(async () => ({ autoApplyImprovementProposals: true })) } as any;
    const applyUseCase = { execute: mock(async () => ({})) } as any;
    const approvalPolicy = { canAutoApply: mock(async () => false) } as any;

    const useCase = new CreateImprovementProposalUseCase(repository, createNotification, getPrefs, applyUseCase, approvalPolicy, undefined, projectScope);
    const result = await useCase.execute({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      title: 'Improve agent prompt',
      projectId: 'project-1',
      source: 'human',
    });

    expect(result.status).toBe(ImprovementProposalStatus.PENDING);
    expect(applyUseCase.execute).not.toHaveBeenCalled();
    // Should have been called twice: once for IMPROVEMENT_PROPOSAL, once for IMPROVEMENT_AWAITING_APPROVAL
    expect(createNotification.execute).toHaveBeenCalledTimes(2);
    expect(notifications[1].type).toBe(NotificationType.IMPROVEMENT_AWAITING_APPROVAL);
  });

  it('sets source=human when created via router', async () => {
    const repository = { create: mock(async (data: any) => ({ ...baseProposal, source: data.source })) } as any;
    const useCase = new CreateImprovementProposalUseCase(repository, undefined, undefined, undefined, undefined, undefined);
    const result = await useCase.execute({
      targetType: ImprovementTargetType.SKILL,
      title: 'New skill',
      source: 'human',
    });

    expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({ source: 'human' }));
    expect(result.source).toBe('human');
  });

  it('falls back gracefully when auto-apply throws', async () => {
    const repository = { create: mock(async () => baseProposal) } as any;
    const createNotification = { execute: mock(async () => null) } as any;
    const getPrefs = { execute: mock(async () => ({ autoApplyImprovementProposals: true })) } as any;
    const applyUseCase = {
      execute: mock(async () => {
        throw new Error('Applier crashed');
      }),
    } as any;
    const approvalPolicy = { canAutoApply: mock(async () => true) } as any;
    const logger = { warn: mock(() => {}) } as any;

    const useCase = new CreateImprovementProposalUseCase(repository, createNotification, getPrefs, applyUseCase, approvalPolicy, logger, projectScope);
    const result = await useCase.execute({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      title: 'Improve agent prompt',
      projectId: 'project-1',
      source: 'ai',
    });

    expect(result.status).toBe(ImprovementProposalStatus.PENDING);
    expect(logger.warn).toHaveBeenCalled();
  });
});
