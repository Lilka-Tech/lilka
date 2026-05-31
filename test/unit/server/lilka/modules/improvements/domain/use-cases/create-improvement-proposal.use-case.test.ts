import { describe, expect, it } from 'bun:test';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { ImprovementPolicyMode } from '@/server/shared/enums/improvements/improvement-policy-mode.enum';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';

const targetId = '00000000-0000-0000-0000-000000000001' as UUID;

describe('CreateImprovementProposalUseCase', () => {
  it('keeps proposals pending when policy requests review', async () => {
    const repository: any = {
      resolvePolicy: async () => ({ mode: ImprovementPolicyMode.REQUEST_REVIEW }),
      createProposal: async (data: any) => ({ id: 'p-1', ...data }),
    };
    const application: any = { apply: async () => ({}) };
    const useCase = new CreateImprovementProposalUseCase(repository, application);

    const proposal = await useCase.execute({
      scopeType: MemoryScopeType.AGENT,
      scopeId: targetId,
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetId,
      title: 'Improve prompt',
      rationale: 'feedback',
      proposedChange: { systemPrompt: 'new prompt' },
    });

    expect(proposal.status).toBe(ImprovementProposalStatus.PENDING_REVIEW);
  });

  it('applies proposals automatically when policy is auto', async () => {
    let appliedBy = '';
    const repository: any = {
      resolvePolicy: async () => ({ mode: ImprovementPolicyMode.AUTO }),
      createProposal: async (data: any) => ({ id: 'p-1', ...data }),
    };
    const application: any = {
      apply: async (proposal: any, by: string) => {
        appliedBy = by;
        return { ...proposal, status: ImprovementProposalStatus.APPLIED };
      },
    };
    const useCase = new CreateImprovementProposalUseCase(repository, application);

    const proposal = await useCase.execute({
      scopeType: MemoryScopeType.AGENT,
      scopeId: targetId,
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetId,
      title: 'Improve prompt',
      rationale: 'feedback',
      proposedChange: { systemPrompt: 'new prompt' },
    });

    expect(appliedBy).toBe('auto' as any);
    expect(proposal.status).toBe(ImprovementProposalStatus.APPLIED);
  });
});
