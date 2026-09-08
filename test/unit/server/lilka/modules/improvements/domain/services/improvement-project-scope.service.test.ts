import { expect, it, mock } from 'bun:test';
import { ImprovementProjectScopeService } from '@/server/lilka/improvements/domain/services/improvement-project-scope.service';
import { ImprovementProposalApplierService } from '@/server/lilka/improvements/domain/services/improvement-proposal-applier.service';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

const agents = mock(async (projectId: string) => [{ id: `agent-${projectId}` }]);
const agencies = mock(async (projectId: string) => [{ id: `agency-${projectId}`, steps: [{ id: `step-${projectId}` }] }]);
const scope = new ImprovementProjectScopeService({ execute: agents } as any, { execute: agencies } as any);
const proposal = { projectId: 'a', targetType: ImprovementTargetType.AGENT_PROMPT, targetId: 'agent-a', title: 'QA' };
it('accepts only project-owned agent, agency and nested step targets', async () => {
  await scope.assertAllowed(proposal);
  for (const change of [
    { ...proposal, targetId: 'agent-b' },
    { ...proposal, proposedChange: { agentId: 'agent-b' } },
    { ...proposal, proposedChange: { attachToAgentId: 'agent-b' } },
    { ...proposal, targetType: ImprovementTargetType.AGENCY, targetId: 'agency-b' },
    { ...proposal, targetType: ImprovementTargetType.AGENCY, targetId: 'agency-a', proposedChange: { action: 'update_step', stepId: 'step-b' } },
  ])
    await expect(scope.assertAllowed(change)).rejects.toThrow('não pertence');
  await scope.assertAllowed({
    ...proposal,
    targetType: ImprovementTargetType.AGENCY,
    targetId: 'agency-a',
    proposedChange: { action: 'update_step', stepId: 'step-a' },
  });
});
it('rejects cross-project creation before persistence or notification', async () => {
  const create = mock();
  const notify = mock();
  const useCase = new CreateImprovementProposalUseCase({ create } as any, { execute: notify } as any, undefined, undefined, undefined, undefined, scope);
  await expect(useCase.execute({ ...proposal, targetId: 'agent-b' })).rejects.toThrow('não pertence');
  expect(create).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
});
it('rechecks ownership at apply time before changing an existing target', async () => {
  const update = mock();
  const applier = new ImprovementProposalApplierService(
    {} as any,
    { execute: update } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    scope,
  );
  await expect(applier.apply({ ...proposal, targetId: 'agent-b', proposedChange: { systemPrompt: 'unsafe' } } as any)).rejects.toThrow('não pertence');
  expect(update).not.toHaveBeenCalled();
});
