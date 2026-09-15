import { describe, expect, it, mock } from 'bun:test';
import { ApplyImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/apply-improvement-proposal.use-case';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

const PROPOSAL_ID = '550e8400-e29b-41d4-a716-446655440030';
const AGENT_ID = '550e8400-e29b-41d4-a716-446655440031';

describe('ApplyImprovementProposalUseCase', () => {
  it('applies a pending proposal and marks it applied', async () => {
    const pendingProposal = {
      id: PROPOSAL_ID,
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetId: AGENT_ID,
      targetName: 'Implementer',
      title: 'Add read-before-edit',
      rationale: 'Evidence',
      proposedChange: { systemPrompt: 'Always read tests first.' },
      validationPlan: null,
      riskAssessment: null,
      status: ImprovementProposalStatus.PENDING,
      metadata: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const queryByIdUseCase = { execute: mock(async () => pendingProposal) };
    const appliedProposal = { ...pendingProposal, status: ImprovementProposalStatus.APPLIED };
    const repository = {
      updateStatus: mock(async () => appliedProposal),
    };
    const applier = {
      apply: mock(async () => ({
        targetType: ImprovementTargetType.AGENT_PROMPT,
        targetId: AGENT_ID,
        summary: 'Updated system prompt for agent "Implementer"',
        details: { agentId: AGENT_ID },
      })),
    };
    const improvementCompleted = mock(async () => {});
    const moduleRef = { get: mock(() => ({ improvementCompleted })) };

    const useCase = new ApplyImprovementProposalUseCase(queryByIdUseCase as any, repository as any, applier as any, moduleRef as any);
    const result = await useCase.execute(PROPOSAL_ID);

    expect(applier.apply).toHaveBeenCalledWith(pendingProposal);
    expect(repository.updateStatus).toHaveBeenCalledWith(PROPOSAL_ID, ImprovementProposalStatus.APPLIED);
    expect(result.proposal.status).toBe(ImprovementProposalStatus.APPLIED);
    expect(result.applyResult.summary).toContain('Updated system prompt');
    // The applied improvement is journaled to the Harness at its completion point.
    expect(improvementCompleted).toHaveBeenCalledWith(appliedProposal);
  });

  it('never fails an applied improvement when the harness checkpoint is unavailable', async () => {
    const pendingProposal = {
      id: PROPOSAL_ID,
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetId: AGENT_ID,
      targetName: 'Implementer',
      title: 'Add read-before-edit',
      rationale: 'Evidence',
      proposedChange: { systemPrompt: 'Always read tests first.' },
      validationPlan: null,
      riskAssessment: null,
      status: ImprovementProposalStatus.PENDING,
      metadata: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const queryByIdUseCase = { execute: mock(async () => pendingProposal) };
    const repository = { updateStatus: mock(async () => ({ ...pendingProposal, status: ImprovementProposalStatus.APPLIED })) };
    const applier = {
      apply: mock(async () => ({ targetType: ImprovementTargetType.AGENT_PROMPT, targetId: AGENT_ID, summary: 'ok', details: {} })),
    };
    const moduleRef = {
      get: mock(() => {
        throw new Error('HarnessCheckpointService not resolvable');
      }),
    };

    const useCase = new ApplyImprovementProposalUseCase(queryByIdUseCase as any, repository as any, applier as any, moduleRef as any);
    const result = await useCase.execute(PROPOSAL_ID);
    expect(result.proposal.status).toBe(ImprovementProposalStatus.APPLIED);
  });
});
