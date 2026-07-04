import { describe, expect, it, mock } from 'bun:test';
import { ImprovementTools } from '@/server/lilka/tools/outbound/tools/lilka/improvement.tools';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

const PROPOSAL_ID = '550e8400-e29b-41d4-a716-446655440020';

function createImprovementTools() {
  const registeredTools = new Map<string, { execute: (args: Record<string, unknown>) => Promise<unknown> }>();
  const registry = {
    register: mock((name: string, definition: { execute: (args: Record<string, unknown>) => Promise<unknown> }) => {
      registeredTools.set(name, definition);
    }),
  };
  const createImprovementProposalUseCase = {
    execute: mock(async (data: Record<string, unknown>) => ({
      id: PROPOSAL_ID,
      status: 'pending',
      ...data,
    })),
  };

  const tools = new ImprovementTools(registry as any, createImprovementProposalUseCase as any);
  tools.registerAll();

  return { registeredTools, createImprovementProposalUseCase };
}

describe('ImprovementTools.propose_improvement', () => {
  it('creates a durable improvement proposal', async () => {
    const { registeredTools, createImprovementProposalUseCase } = createImprovementTools();

    const result = await registeredTools.get('propose_improvement')!.execute({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetName: 'Implementer',
      title: 'Add read-before-edit rule',
      rationale: 'Agent edited without reading tests.',
      proposedChange: { systemPromptDelta: 'Always read tests first.' },
      validationPlan: 'Verify read_file on tests before replace.',
    });

    expect(createImprovementProposalUseCase.execute).toHaveBeenCalled();
    expect(result).toMatchObject({
      success: true,
      entity: 'improvement_proposal',
      action: 'created',
      id: PROPOSAL_ID,
    });
  });
});
