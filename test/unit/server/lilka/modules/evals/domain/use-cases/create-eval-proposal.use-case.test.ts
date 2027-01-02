import { describe, expect, it, mock } from 'bun:test';
import { CreateEvalProposalUseCase } from '@/server/lilka/evals/domain/use-cases/create-eval-proposal.use-case';
import { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';

const projectScope = { assertAllowed: async () => undefined } as any;

const PROPOSAL_ID = '550e8400-e29b-41d4-a716-446655440050';

const baseProposal = {
  id: PROPOSAL_ID,
  targetType: EvalTargetType.AGENT_PROMPT,
  targetId: 'agent-1',
  targetName: 'Coder',
  projectId: 'project-1',
  title: 'Improve agent prompt',
  rationale: 'Evidence from last conversation',
  proposedChange: { systemPrompt: 'new prompt' },
  validationPlan: null,
  riskAssessment: null,
  status: EvalProposalStatus.PENDING,
  source: 'human',
  metadata: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('CreateEvalProposalUseCase', () => {
  it('creates a proposal and does not auto-apply when prefs are off', async () => {
    const repository = { create: mock(async () => baseProposal) } as any;
    const createNotification = { execute: mock(async () => null) } as any;
    const getPrefs = { execute: mock(async () => ({ autoApplyEvalPolicy: 'off' })) } as any;
    const applyUseCase = { execute: mock(async () => ({})) } as any;
    const approvalPolicy = { canAutoApply: mock(async () => true) } as any;

    const useCase = new CreateEvalProposalUseCase(repository, createNotification, getPrefs, applyUseCase, approvalPolicy, undefined, projectScope);
    const result = await useCase.execute({
      targetType: EvalTargetType.AGENT_PROMPT,
      title: 'Improve agent prompt',
      projectId: 'project-1',
      source: 'human',
    });

    expect(result).toEqual(baseProposal);
    expect(applyUseCase.execute).not.toHaveBeenCalled();
    expect(approvalPolicy.canAutoApply).toHaveBeenCalledWith('project-1');
  });

  it('auto-applies when prefs are on and policy allows', async () => {
    const appliedProposal = { ...baseProposal, status: EvalProposalStatus.APPLIED };
    const repository = { create: mock(async () => baseProposal) } as any;
    const createNotification = { execute: mock(async () => null) } as any;
    const getPrefs = { execute: mock(async () => ({ autoApplyEvalPolicy: 'always' })) } as any;
    const applyUseCase = { execute: mock(async () => ({ proposal: appliedProposal, applyResult: { summary: 'done' } })) } as any;
    const approvalPolicy = { canAutoApply: mock(async () => true) } as any;

    const useCase = new CreateEvalProposalUseCase(repository, createNotification, getPrefs, applyUseCase, approvalPolicy, undefined, projectScope);
    const result = await useCase.execute({
      targetType: EvalTargetType.AGENT_PROMPT,
      title: 'Improve agent prompt',
      projectId: 'project-1',
      source: 'human',
    });

    expect(result.status).toBe(EvalProposalStatus.APPLIED);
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
    const getPrefs = { execute: mock(async () => ({ autoApplyEvalPolicy: 'always' })) } as any;
    const applyUseCase = { execute: mock(async () => ({})) } as any;
    const approvalPolicy = { canAutoApply: mock(async () => false) } as any;

    const useCase = new CreateEvalProposalUseCase(repository, createNotification, getPrefs, applyUseCase, approvalPolicy, undefined, projectScope);
    const result = await useCase.execute({
      targetType: EvalTargetType.AGENT_PROMPT,
      title: 'Improve agent prompt',
      projectId: 'project-1',
      source: 'human',
    });

    expect(result.status).toBe(EvalProposalStatus.PENDING);
    expect(applyUseCase.execute).not.toHaveBeenCalled();
    // Should have been called twice: once for EVAL_PROPOSAL, once for EVAL_AWAITING_APPROVAL
    expect(createNotification.execute).toHaveBeenCalledTimes(2);
    expect(notifications[1].type).toBe(NotificationType.EVAL_AWAITING_APPROVAL);
  });

  it('sets source=human when created via router', async () => {
    const repository = { create: mock(async (data: any) => ({ ...baseProposal, source: data.source })) } as any;
    const useCase = new CreateEvalProposalUseCase(repository, undefined, undefined, undefined, undefined, undefined);
    const result = await useCase.execute({
      targetType: EvalTargetType.SKILL,
      title: 'New skill',
      source: 'human',
    });

    expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({ source: 'human' }));
    expect(result.source).toBe('human');
  });

  it('falls back gracefully when auto-apply throws', async () => {
    const repository = { create: mock(async () => baseProposal) } as any;
    const createNotification = { execute: mock(async () => null) } as any;
    const getPrefs = { execute: mock(async () => ({ autoApplyEvalPolicy: 'always' })) } as any;
    const applyUseCase = {
      execute: mock(async () => {
        throw new Error('Applier crashed');
      }),
    } as any;
    const approvalPolicy = { canAutoApply: mock(async () => true) } as any;
    const logger = { warn: mock(() => {}) } as any;

    const useCase = new CreateEvalProposalUseCase(repository, createNotification, getPrefs, applyUseCase, approvalPolicy, logger, projectScope);
    const result = await useCase.execute({
      targetType: EvalTargetType.AGENT_PROMPT,
      title: 'Improve agent prompt',
      projectId: 'project-1',
      source: 'ai',
    });

    expect(result.status).toBe(EvalProposalStatus.PENDING);
    expect(logger.warn).toHaveBeenCalled();
  });
});
