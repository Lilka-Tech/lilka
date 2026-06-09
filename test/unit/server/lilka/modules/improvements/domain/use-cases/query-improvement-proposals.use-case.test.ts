import { describe, expect, it } from 'bun:test';
import { QueryImprovementProposalsUseCase } from '@/server/lilka/improvements/domain/use-cases/query-improvement-proposals.use-case';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import type { UUID } from '@/server/shared/types/uuid';

const targetId = '00000000-0000-0000-0000-000000000001' as UUID;
const proposalId = '00000000-0000-0000-0000-000000000002' as UUID;

describe('QueryImprovementProposalsUseCase', () => {
  it('enriches legacy agent proposals with the current prompt when pending review', async () => {
    const repository: any = {
      queryProposals: async () => [
        {
          id: proposalId,
          targetType: ImprovementTargetType.AGENT_PROMPT,
          targetId,
          status: ImprovementProposalStatus.PENDING_REVIEW,
          proposedChange: { systemPrompt: 'new prompt' },
        },
      ],
      queryRevisions: async () => [],
    };
    const agentTargets: any = {
      queryById: async () => ({ id: targetId, systemPrompt: 'old prompt' }),
    };
    const skillFileTargets: any = { findById: async () => null };
    const useCase = new QueryImprovementProposalsUseCase(repository, agentTargets, skillFileTargets);

    const proposals = await useCase.execute();

    expect(proposals[0]?.proposedChange.previousSystemPrompt).toBe('old prompt');
  });

  it('uses revision beforeSnapshot for applied skill_file proposals without stored previous content', async () => {
    const repository: any = {
      queryProposals: async () => [
        {
          id: proposalId,
          targetType: ImprovementTargetType.SKILL_FILE,
          targetId,
          status: ImprovementProposalStatus.APPLIED,
          proposedChange: { content: 'new content' },
        },
      ],
      queryRevisions: async () => [{ beforeSnapshot: { content: 'old content' } }],
    };
    const agentTargets: any = { queryById: async () => ({ id: targetId, systemPrompt: '' }) };
    const skillFileTargets: any = { findById: async () => null };
    const useCase = new QueryImprovementProposalsUseCase(repository, agentTargets, skillFileTargets);

    const proposals = await useCase.execute();

    expect(proposals[0]?.proposedChange.previousContent).toBe('old content');
  });
});
