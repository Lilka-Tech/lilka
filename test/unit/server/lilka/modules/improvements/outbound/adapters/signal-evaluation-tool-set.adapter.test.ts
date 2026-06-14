import { describe, expect, it, mock } from 'bun:test';
import { SignalEvaluationToolSetAdapter } from '@/server/lilka/improvements/outbound/adapters/signal-evaluation-tool-set.adapter';
import { SIGNAL_EVALUATION_HARNESS_VERSION } from '@/server/lilka/improvements/outbound/seed/signal-evaluation-harness.prompt';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

const AGENT_ID = '00000000-0000-0000-0000-000000000002';
const SIGNAL_ID = '00000000-0000-0000-0000-000000000003';

function makeAdapter() {
  const createProposalUseCase = {
    execute: mock(async (input: any) => ({ id: '00000000-0000-0000-0000-000000000004', title: input.title })),
  };
  const adapter = new SignalEvaluationToolSetAdapter(
    {
      queryConversationHistory: mock(async () => []),
      queryAgentDetails: mock(async () => null),
      queryAgents: mock(async () => []),
      querySkillFiles: mock(async () => []),
      querySkills: mock(async () => []),
      queryAgencyDetails: mock(async () => null),
      queryAgencies: mock(async () => []),
      queryMemories: mock(async () => []),
    } as any,
    { querySignals: mock(async () => []) } as any,
    createProposalUseCase as any,
  );
  return { adapter, createProposalUseCase };
}

function completePrompt() {
  return [
    'You are the Implementation Agent for Lilka.',
    'Always inspect the current repository state before proposing changes.',
    'Prefer existing module boundaries, DTO schemas, and frontend component patterns.',
    'When changing code, explain the target files, validation, and residual risks.',
    'Keep user scope boundaries strict and do not rewrite unrelated files.',
    'Use concrete file paths, symbols, commands, and test results in final responses.',
    'For automatic improvement proposals, preserve existing responsibilities and add missing context.',
    'Follow this operational checklist on every task:',
    '- Read the relevant files before editing.',
    '- Identify the smallest safe change.',
    '- Validate with focused tests.',
    '- Report what changed and what was not validated.',
    '- Avoid generic advice when the repo provides a concrete pattern.',
    '- Keep memory and improvement responsibilities separate.',
    '- Treat prompt changes as broad behavior changes with blast radius.',
    '- Prefer exact target ids and fields over informal labels.',
  ].join('\n');
}

function completeSkillFile() {
  return [
    '# Repo implementation workflow',
    '',
    'Use this skill when the user asks for code changes in the current repository and expects implementation, validation, and a concise handoff.',
    '',
    'Start from the live repository state. Search with rg, read the relevant files, and identify the existing module boundary before proposing or editing code.',
    '',
    'Keep the change scoped to the requested behavior. Preserve unrelated dirty worktree changes, and never revert files that the user or another process may have changed.',
    '',
    'When editing, use the repository patterns already present. Prefer existing services, DTOs, adapters, and tests over introducing a parallel abstraction.',
    '',
    'Validation should match risk: run focused tests for the touched module, then typecheck when shared contracts or frontend code changed. Report exact commands and residual gaps.',
    '',
    'Final responses should name the concrete files touched, what behavior changed, which validations ran, and any unrelated baseline failures that remain.',
  ].join('\n');
}

describe('SignalEvaluationToolSetAdapter', () => {
  it('rejects generic agent prompt proposals before creating records', async () => {
    const { adapter, createProposalUseCase } = makeAdapter();
    const { tools } = adapter.build(MemoryScopeType.AGENT, AGENT_ID as any, SIGNAL_ID);

    const result = await (tools.submit_proposal as any).execute({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetId: AGENT_ID,
      title: 'Update prompt',
      rationale: 'The agent missed context and should be improved.',
      proposedChange: { systemPrompt: 'Be better.' },
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('rationale must explain');
    expect(createProposalUseCase.execute).not.toHaveBeenCalled();
  });

  it('creates structured proposals with review metadata', async () => {
    const { adapter, createProposalUseCase } = makeAdapter();
    const { tools, proposals } = adapter.build(MemoryScopeType.AGENT, AGENT_ID as any, SIGNAL_ID);

    const result = await (tools.submit_proposal as any).execute({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetId: AGENT_ID,
      targetField: 'systemPrompt',
      title: 'Update Implementation Agent prompt with repo-first checks',
      rationale:
        'The signal shows the agent missed a project convention during implementation. This is systemic because the prompt lacks an explicit repo-first inspection and validation rule.',
      proposedChange: {
        systemPrompt: completePrompt(),
        changeSummary: 'Adds repo-first inspection, exact target reporting, and validation expectations to the agent prompt.',
        target: { type: ImprovementTargetType.AGENT_PROMPT, id: AGENT_ID, field: 'systemPrompt', name: 'Implementation Agent' },
        evidence: [{ source: 'signal', excerpt: 'The prompt missed the project convention.', interpretation: 'The current prompt lacks convention lookup.' }],
        editPlan: [
          {
            operation: 'replace',
            path: 'agent.systemPrompt',
            before: 'Prompt does not require repo convention inspection.',
            after: 'Prompt requires repo inspection and focused validation.',
          },
        ],
        validationPlan: ['Run the focused agent prompt test and review the generated proposal payload.'],
        riskNotes: ['Changing an agent prompt affects all future conversations with that agent.'],
        expectedOutcome: 'Future runs inspect local conventions before editing and report concrete validation results.',
        rollbackNotes: 'Restore the previous systemPrompt from the proposal revision beforeSnapshot.',
      },
    });

    expect(result).toEqual({ success: true, proposalId: '00000000-0000-0000-0000-000000000004' });
    expect(proposals).toEqual([{ id: '00000000-0000-0000-0000-000000000004', title: 'Update Implementation Agent prompt with repo-first checks' }]);
    expect(createProposalUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeType: MemoryScopeType.AGENT,
        scopeId: AGENT_ID,
        targetType: ImprovementTargetType.AGENT_PROMPT,
        targetId: AGENT_ID,
        targetField: 'systemPrompt',
        signalId: SIGNAL_ID,
        metadata: expect.objectContaining({ generatedBy: 'signal-evaluation', harnessVersion: SIGNAL_EVALUATION_HARNESS_VERSION }),
      }),
    );
  });

  it('allows Improvement Manager self-improvement as a concrete agent prompt proposal', async () => {
    const { adapter, createProposalUseCase } = makeAdapter();
    const { tools } = adapter.build(MemoryScopeType.AGENT, AGENT_ID as any, SIGNAL_ID);

    const result = await (tools.submit_proposal as any).execute({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetId: AGENT_ID,
      targetField: 'systemPrompt',
      title: 'Update Improvement Manager prompt with proposal-quality examples',
      rationale:
        'The signal shows automated improvement proposals were too generic and did not show the target field, content, validation, or rollback. This is systemic because the evaluator prompt lacked concrete examples and target-selection rules.',
      proposedChange: {
        systemPrompt: completePrompt(),
        changeSummary: 'Adds stricter self-improvement rules and proposal-quality examples to the Improvement Manager prompt.',
        target: { type: ImprovementTargetType.AGENT_PROMPT, id: AGENT_ID, field: 'systemPrompt', name: 'Improvement Manager' },
        evidence: [
          {
            source: 'signal',
            excerpt: 'The proposals tab showed only generic title/problem details.',
            interpretation: 'The evaluator needs stricter reviewable proposal instructions.',
          },
        ],
        editPlan: [
          {
            operation: 'replace',
            path: 'agent.systemPrompt',
            before: 'Prompt lacks explicit self-improvement examples and proposal-quality gates.',
            after: 'Prompt includes self-improvement, target-selection, and reviewable payload rules.',
          },
        ],
        validationPlan: ['Run the signal evaluation tool-set tests and inspect a generated proposal payload.'],
        riskNotes: ['Changing Improvement Manager behavior affects future automated proposal generation.'],
        expectedOutcome: 'Future improvement proposals include exact target, content, evidence, validation, risks, and rollback details.',
        rollbackNotes: 'Restore the previous Improvement Manager systemPrompt from the proposal revision beforeSnapshot.',
      },
    });

    expect(result).toEqual({ success: true, proposalId: '00000000-0000-0000-0000-000000000004' });
    expect(createProposalUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        targetType: ImprovementTargetType.AGENT_PROMPT,
        targetId: AGENT_ID,
        targetField: 'systemPrompt',
      }),
    );
  });

  it('rejects memory proposals even when called directly', async () => {
    const { adapter, createProposalUseCase } = makeAdapter();
    const { tools } = adapter.build(MemoryScopeType.AGENT, AGENT_ID as any, SIGNAL_ID);

    const result = await (tools.submit_proposal as any).execute({
      targetType: ImprovementTargetType.MEMORY,
      targetId: null,
      targetField: 'content',
      title: 'Create memory from user preference',
      rationale:
        'The signal contains a user preference that might be useful later, but this direct call should still be rejected because memory changes belong to Memory Manager.',
      proposedChange: {
        changeSummary: 'Attempts to create a memory entry from a preference.',
        target: { type: ImprovementTargetType.MEMORY, field: 'content', name: 'User preference memory' },
        evidence: [{ source: 'signal', excerpt: 'The user prefers exact file references.', interpretation: 'This belongs to memory, not improvements.' }],
        editPlan: [{ operation: 'create', path: 'memory', before: 'No memory.', after: 'New memory.' }],
        validationPlan: ['Review ownership boundary.'],
        riskNotes: ['Improvement Manager would take over Memory Manager responsibility.'],
        expectedOutcome: 'The invalid proposal should be rejected before persistence.',
        rollbackNotes: 'No persisted proposal should exist.',
      },
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('Memory changes belong to Memory Manager');
    expect(createProposalUseCase.execute).not.toHaveBeenCalled();
  });

  it('creates structured new skill proposals without a target id', async () => {
    const { adapter, createProposalUseCase } = makeAdapter();
    const { tools } = adapter.build(MemoryScopeType.PROJECT, null, SIGNAL_ID);

    const result = await (tools.submit_proposal as any).execute({
      targetType: ImprovementTargetType.SKILL,
      targetId: null,
      targetField: 'files',
      title: 'Create repo implementation workflow skill',
      rationale:
        'The signal shows a repeatable repository implementation workflow with missing skill coverage. This is systemic because future code-edit sessions need the same inspection, scoping, and validation rules.',
      proposedChange: {
        name: 'Repo implementation workflow',
        description: 'Use when implementing scoped code changes in the active repository.',
        files: [{ path: 'SKILL.md', content: completeSkillFile() }],
        changeSummary: 'Creates a reusable skill that captures the user workflow for scoped repository implementation.',
        target: { type: ImprovementTargetType.SKILL, field: 'files', name: 'Repo implementation workflow' },
        evidence: [
          {
            source: 'signal',
            excerpt: 'The user expects repo-first implementation with focused validation.',
            interpretation: 'The workflow should be reusable as skill guidance.',
          },
        ],
        editPlan: [
          {
            operation: 'create',
            path: 'skills/Repo implementation workflow/SKILL.md',
            before: 'No matching skill exists.',
            after: 'A skill documents repo-first implementation and validation behavior.',
          },
        ],
        validationPlan: ['Review the new skill name, description, and SKILL.md content before applying.'],
        riskNotes: ['A broad skill name could be selected for unrelated work if the description is vague.'],
        expectedOutcome: 'Future sessions can select this skill and follow the same repo-first implementation workflow.',
        rollbackNotes: 'Reject the proposal before applying, or delete the created skill if it was applied incorrectly.',
      },
    });

    expect(result).toEqual({ success: true, proposalId: '00000000-0000-0000-0000-000000000004' });
    expect(createProposalUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        targetType: ImprovementTargetType.SKILL,
        targetId: null,
        targetField: 'files',
        proposedChange: expect.objectContaining({
          name: 'Repo implementation workflow',
          files: [{ path: 'SKILL.md', content: completeSkillFile() }],
        }),
      }),
    );
  });

  it('rejects new skill proposals with stub skill content', async () => {
    const { adapter, createProposalUseCase } = makeAdapter();
    const { tools } = adapter.build(MemoryScopeType.PROJECT, null, SIGNAL_ID);

    const result = await (tools.submit_proposal as any).execute({
      targetType: ImprovementTargetType.SKILL,
      targetId: null,
      targetField: 'files',
      title: 'Create repo implementation workflow skill',
      rationale:
        'The signal shows a repeatable repository implementation workflow with missing skill coverage. This is systemic because future code-edit sessions need the same inspection, scoping, and validation rules.',
      proposedChange: {
        name: 'Repo implementation workflow',
        description: 'Use when implementing scoped code changes in the active repository.',
        files: [{ path: 'SKILL.md', content: '# Repo implementation workflow\n\nDo the task well.' }],
        changeSummary: 'Creates a reusable skill that captures the user workflow for scoped repository implementation.',
        target: { type: ImprovementTargetType.SKILL, field: 'files', name: 'Repo implementation workflow' },
        evidence: [{ source: 'signal', excerpt: 'Needs a repeatable workflow.', interpretation: 'A skill is missing.' }],
        editPlan: [{ operation: 'create', path: 'skills/Repo implementation workflow/SKILL.md', before: 'No skill.', after: 'New skill.' }],
        validationPlan: ['Review the new skill content.'],
        riskNotes: ['A stub skill would not improve future sessions.'],
        expectedOutcome: 'Future sessions can select this skill and follow a reusable workflow.',
        rollbackNotes: 'Reject the proposal before applying.',
      },
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('concrete workflow guidance');
    expect(createProposalUseCase.execute).not.toHaveBeenCalled();
  });

  it('creates structured agency flow proposals for existing agencies', async () => {
    const { adapter, createProposalUseCase } = makeAdapter();
    const { tools } = adapter.build(MemoryScopeType.AGENCY, AGENT_ID as any, SIGNAL_ID);

    const result = await (tools.submit_proposal as any).execute({
      targetType: ImprovementTargetType.AGENCY,
      targetId: AGENT_ID,
      targetField: 'steps',
      title: 'Update Build Agency with bounded QA quality gate',
      rationale:
        'The signal shows the agency repeatedly completes implementation without a review loop. This is systemic because the existing flow lacks a quality gate step that can return to implementation when validation fails.',
      proposedChange: {
        changeSummary: 'Adds a QA quality gate after implementation and bounds retries before the agency can finish.',
        target: { type: ImprovementTargetType.AGENCY, id: AGENT_ID, field: 'steps', name: 'Build Agency' },
        steps: [
          {
            key: 'implement',
            name: 'Implement change',
            description: 'Make the requested code change using the implementation agent.',
            order: 0,
            agentId: AGENT_ID,
            isQualityGate: false,
          },
          {
            key: 'qa',
            name: 'Quality check',
            description: 'Review the implementation and return to implementation if validation fails.',
            order: 1,
            agentId: AGENT_ID,
            isQualityGate: true,
            returnToStepKey: 'implement',
            maxRetries: 2,
          },
        ],
        evidence: [
          {
            source: 'signal',
            excerpt: 'The agency finished without a QA loop.',
            interpretation: 'The flow needs a bounded quality gate.',
          },
        ],
        editPlan: [
          {
            operation: 'replace',
            path: 'agency.steps',
            before: 'Implementation step finishes directly.',
            after: 'Implementation is followed by a QA quality gate that can return to implementation.',
          },
        ],
        validationPlan: ['Review the agency flow canvas and run a task through the agency.'],
        riskNotes: ['A new quality gate may increase execution time for agency tasks.'],
        expectedOutcome: 'Future agency tasks include an explicit validation loop before completion.',
        rollbackNotes: 'Restore the previous agency steps from the proposal revision beforeSnapshot.',
      },
    });

    expect(result).toEqual({ success: true, proposalId: '00000000-0000-0000-0000-000000000004' });
    expect(createProposalUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        targetType: ImprovementTargetType.AGENCY,
        targetId: AGENT_ID,
        targetField: 'steps',
      }),
    );
  });

  it('rejects agency quality gates without an explicit return step key', async () => {
    const { adapter, createProposalUseCase } = makeAdapter();
    const { tools } = adapter.build(MemoryScopeType.AGENCY, AGENT_ID as any, SIGNAL_ID);

    const result = await (tools.submit_proposal as any).execute({
      targetType: ImprovementTargetType.AGENCY,
      targetId: AGENT_ID,
      targetField: 'steps',
      title: 'Update Build Agency with QA gate',
      rationale:
        'The signal shows the agency needs review before completion. This is systemic because every execution of this agency would otherwise skip validation.',
      proposedChange: {
        changeSummary: 'Adds a QA quality gate after implementation.',
        target: { type: ImprovementTargetType.AGENCY, id: AGENT_ID, field: 'steps', name: 'Build Agency' },
        steps: [{ key: 'qa', name: 'Quality check', order: 0, agentId: AGENT_ID, isQualityGate: true }],
        evidence: [{ source: 'signal', excerpt: 'Needs QA.', interpretation: 'Agency flow lacks a quality gate.' }],
        editPlan: [{ operation: 'replace', path: 'agency.steps', before: 'No QA.', after: 'QA gate.' }],
        validationPlan: ['Review the agency flow.'],
        riskNotes: ['The gate can block task completion.'],
        expectedOutcome: 'Future runs validate before finishing.',
        rollbackNotes: 'Restore the previous agency steps from beforeSnapshot.',
      },
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('quality gate steps must include returnToStepKey');
    expect(createProposalUseCase.execute).not.toHaveBeenCalled();
  });
});
