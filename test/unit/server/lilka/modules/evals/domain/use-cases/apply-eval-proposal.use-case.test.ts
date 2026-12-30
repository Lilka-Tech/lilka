import { describe, expect, it, mock } from 'bun:test';
import { ApplyEvalProposalUseCase } from '@/server/lilka/evals/domain/use-cases/apply-eval-proposal.use-case';
import { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';

const PROPOSAL_ID = '550e8400-e29b-41d4-a716-446655440030';
const AGENT_ID = '550e8400-e29b-41d4-a716-446655440031';

describe('ApplyEvalProposalUseCase', () => {
  it('applies a pending proposal and marks it applied', async () => {
    const pendingProposal = {
      id: PROPOSAL_ID,
      targetType: EvalTargetType.AGENT_PROMPT,
      targetId: AGENT_ID,
      targetName: 'Implementer',
      title: 'Add read-before-edit',
      rationale: 'Evidence',
      proposedChange: { systemPrompt: 'Always read tests first.' },
      validationPlan: null,
      riskAssessment: null,
      status: EvalProposalStatus.PENDING,
      metadata: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const queryByIdUseCase = { execute: mock(async () => pendingProposal) };
    const appliedProposal = { ...pendingProposal, status: EvalProposalStatus.APPLIED };
    const repository = {
      updateStatus: mock(async () => appliedProposal),
    };
    const applier = {
      apply: mock(async () => ({
        targetType: EvalTargetType.AGENT_PROMPT,
        targetId: AGENT_ID,
        summary: 'Updated system prompt for agent "Implementer"',
        details: { agentId: AGENT_ID },
      })),
    };
    const evalProposalCompleted = mock(async () => {});
    const moduleRef = { get: mock(() => ({ evalProposalCompleted })) };

    const useCase = new ApplyEvalProposalUseCase(queryByIdUseCase as any, repository as any, applier as any, moduleRef as any);
    const result = await useCase.execute(PROPOSAL_ID);

    expect(applier.apply).toHaveBeenCalledWith(pendingProposal);
    expect(repository.updateStatus).toHaveBeenCalledWith(PROPOSAL_ID, EvalProposalStatus.APPLIED);
    expect(result.proposal.status).toBe(EvalProposalStatus.APPLIED);
    expect(result.applyResult.summary).toContain('Updated system prompt');
    // The applied improvement is journaled to the Harness at its completion point.
    expect(evalProposalCompleted).toHaveBeenCalledWith(appliedProposal);
  });

  it('never fails an applied improvement when the harness checkpoint is unavailable', async () => {
    const pendingProposal = {
      id: PROPOSAL_ID,
      targetType: EvalTargetType.AGENT_PROMPT,
      targetId: AGENT_ID,
      targetName: 'Implementer',
      title: 'Add read-before-edit',
      rationale: 'Evidence',
      proposedChange: { systemPrompt: 'Always read tests first.' },
      validationPlan: null,
      riskAssessment: null,
      status: EvalProposalStatus.PENDING,
      metadata: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const queryByIdUseCase = { execute: mock(async () => pendingProposal) };
    const repository = { updateStatus: mock(async () => ({ ...pendingProposal, status: EvalProposalStatus.APPLIED })) };
    const applier = {
      apply: mock(async () => ({ targetType: EvalTargetType.AGENT_PROMPT, targetId: AGENT_ID, summary: 'ok', details: {} })),
    };
    const moduleRef = {
      get: mock(() => {
        throw new Error('HarnessCheckpointService not resolvable');
      }),
    };

    const useCase = new ApplyEvalProposalUseCase(queryByIdUseCase as any, repository as any, applier as any, moduleRef as any);
    const result = await useCase.execute(PROPOSAL_ID);
    expect(result.proposal.status).toBe(EvalProposalStatus.APPLIED);
  });

  it('applies executable hook, tool, and agency station maxRetries proposals via EvalProposalApplierService', async () => {
    const { EvalProposalApplierService } = await import('@/server/lilka/evals/domain/services/eval-proposal-applier.service');
    const { DotAgentsHookLoaderService } = await import('@/server/lilka/hooks/application/services/dotagents-hook-loader.service');
    const { DotAgentsToolFilesService } = await import('@/server/lilka/tools/application/services/dotagents-tool-files.service');
    const { DotAgentsToolLoaderService } = await import('@/server/lilka/tools/application/services/dotagents-tool-loader.service');
    const { QueryAgencyByIdUseCase } = await import('@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case');

    const saveHookSource = mock(async () => ({ event: 'tool_calling_before', relativePath: 'hooks/tool_calling_before/demo.ts' }));
    const saveToolSource = mock(async () => ({ relativePath: 'tools/workspace/demo.ts' }));
    const invalidateProjectToolsCache = mock(() => {});
    const updateStep = mock(async (payload: any) => ({ id: payload.id, name: 'Security & QA Sub-Line Gate' }));
    const queryAgency = { execute: mock(async () => ({ id: 'ag-1', steps: [{ id: 'step-99', name: 'Security & QA Sub-Line Gate' }] })) };

    const moduleRef = {
      get: (token: unknown) => {
        if (token === DotAgentsHookLoaderService) return { saveHookSource, list: async () => ({ hooks: [] }) };
        if (token === DotAgentsToolFilesService) return { saveToolSource };
        if (token === DotAgentsToolLoaderService) return { invalidateProjectToolsCache };
        if (token === QueryAgencyByIdUseCase) return queryAgency;
        return undefined;
      },
    };
    const applier = new EvalProposalApplierService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { execute: updateStep } as any,
      {} as any,
      { assertAllowed: async () => undefined } as any,
      undefined,
      moduleRef as any,
    );

    const hookRes = await applier.apply({
      id: 'p-hook',
      projectId: 'proj-1',
      targetType: EvalTargetType.HOOK,
      targetId: 'tool_calling_before/demo',
      proposedChange: { event: 'tool_calling_before', slug: 'demo', source: 'export default {}' },
    } as any);
    expect(hookRes.targetType).toBe(EvalTargetType.HOOK);
    expect(saveHookSource).toHaveBeenCalledTimes(1);

    const toolRes = await applier.apply({
      id: 'p-tool',
      projectId: 'proj-1',
      targetType: EvalTargetType.TOOL,
      targetId: 'workspace/demo',
      proposedChange: { packSlug: 'workspace', slug: 'demo', source: 'export default {}' },
    } as any);
    expect(toolRes.targetType).toBe(EvalTargetType.TOOL);
    expect(saveToolSource).toHaveBeenCalledTimes(1);
    expect(invalidateProjectToolsCache).toHaveBeenCalledWith('proj-1');

    const agencyRes = await applier.apply({
      id: 'p-agency',
      projectId: 'proj-1',
      targetType: EvalTargetType.AGENCY,
      targetId: 'ag-1',
      proposedChange: { action: 'update_step', station: 'Security & QA Sub-Line Gate', maxRetries: 2 },
    } as any);
    expect(agencyRes.details.maxRetries).toBe(2);
    expect(updateStep).toHaveBeenCalledWith({ id: 'step-99', maxRetries: 2 });
  });
});
