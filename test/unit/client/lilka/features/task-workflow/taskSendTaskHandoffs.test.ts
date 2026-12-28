import { describe, expect, it } from 'bun:test';
import { extractSendTaskHandoffs, resolveHandoffTargetName } from '@/client/lilka/features/task-workflow/utils/taskSendTaskHandoffs';

describe('extractSendTaskHandoffs', () => {
  it('extracts successful send_task calls from message stream parts', () => {
    const handoffs = extractSendTaskHandoffs(
      [
        {
          id: 'message-1',
          stepId: 'review',
          createdAt: '2026-09-02T12:00:00.000Z',
          streamParts: [
            { type: 'tool-call', toolCallId: 'send-1', toolName: 'send_task', input: { instruction: 'Revise o patch', targetStepId: 'implement' } },
            { type: 'tool-result', toolCallId: 'send-1', toolName: 'send_task', output: { success: true } },
          ],
        },
      ],
      [
        { stepId: 'review', stepName: 'Review', agentName: 'Reviewer', input: 'task', status: 'completed', attempt: 1 },
        { stepId: 'implement', stepName: 'Implement', agentName: 'Coder', input: '', status: 'running', attempt: 1 },
      ],
      {
        id: 'task-1',
        status: 'running',
        input: 'Build feature',
        createdAt: '2026-09-02T11:00:00.000Z',
        agentVersions: [
          { stepId: 'review', agentId: 'agent-review', agentName: 'Reviewer' },
          { stepId: 'implement', agentId: 'agent-code', agentName: 'Coder' },
        ],
      },
    );

    expect(handoffs).toEqual([
      expect.objectContaining({
        kind: 'send_task',
        fromAgentName: 'Reviewer',
        toAgentName: 'Coder',
        instruction: 'Revise o patch',
        fromStepId: 'review',
        targetStepId: 'implement',
      }),
    ]);
  });

  it('falls back to step execution transitions when messages are unavailable', () => {
    const handoffs = extractSendTaskHandoffs(
      [],
      [
        {
          stepId: 'plan',
          stepName: 'Plan',
          agentName: 'Planner',
          input: 'Build feature',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:00:00.000Z',
        },
        {
          stepId: 'build',
          stepName: 'Build',
          agentName: 'Builder',
          input: 'Implement the plan',
          status: 'running',
          attempt: 1,
          startedAt: '2026-09-02T11:05:00.000Z',
        },
      ],
      null,
    );

    expect(handoffs).toEqual([
      expect.objectContaining({
        fromAgentName: 'Planner',
        toAgentName: 'Builder',
        instruction: 'Implement the plan',
      }),
    ]);
  });

  it('does not infer send_task between parallel sibling branches', () => {
    const handoffs = extractSendTaskHandoffs(
      [],
      [
        {
          stepId: 'parallel',
          stepName: 'Paralelo',
          agentName: null,
          input: 'shared input',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:00:00.000Z',
        },
        {
          stepId: 'task-1',
          stepName: 'Tarefa 1',
          parentStepId: 'parallel',
          agentName: 'Agent A',
          input: 'shared input',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:01:00.000Z',
        },
        {
          stepId: 'task-2',
          stepName: 'Tarefa 2',
          parentStepId: 'parallel',
          agentName: 'Agent B',
          input: 'shared input',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:02:00.000Z',
        },
      ],
      null,
    );

    expect(handoffs).toEqual([]);
  });

  it('deduplicates message handoffs for the same route and attempt', () => {
    const handoffs = extractSendTaskHandoffs(
      [
        {
          id: 'message-1',
          stepId: 'review',
          createdAt: '2026-09-02T12:00:00.000Z',
          streamParts: [
            { type: 'tool-call', toolCallId: 'send-1', toolName: 'send_task', input: { instruction: 'Revise', targetStepId: 'implement' } },
            { type: 'tool-result', toolCallId: 'send-1', toolName: 'send_task', output: { success: true } },
          ],
        },
        {
          id: 'message-2',
          stepId: 'review',
          createdAt: '2026-09-02T12:00:01.000Z',
          streamParts: [
            { type: 'tool-call', toolCallId: 'send-2', toolName: 'send_task', input: { instruction: 'Revise again', targetStepId: 'implement' } },
            { type: 'tool-result', toolCallId: 'send-2', toolName: 'send_task', output: { success: true } },
          ],
        },
      ],
      [{ stepId: 'review', stepName: 'Review', agentName: 'Reviewer', input: 'task', status: 'completed', attempt: 1 }],
      null,
    );

    expect(handoffs).toHaveLength(2);
    expect(handoffs.map((item) => item.instruction)).toEqual(['Revise', 'Revise again']);
  });

  it('prefers message handoffs over record fallback for the same route', () => {
    const handoffs = extractSendTaskHandoffs(
      [
        {
          id: 'message-1',
          stepId: 'inner-work',
          createdAt: '2026-09-02T12:00:00.000Z',
          streamParts: [
            { type: 'tool-call', toolCallId: 'send-1', toolName: 'send_task', input: { instruction: 'Finalize subagency', targetStepId: 'inner-final' } },
            { type: 'tool-result', toolCallId: 'send-1', toolName: 'send_task', output: { success: true } },
          ],
        },
      ],
      [
        {
          stepId: 'inner-work',
          stepName: 'Work',
          agencyId: 'inner-agency',
          agentName: 'Inner',
          input: 'task',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:00:00.000Z',
        },
        {
          stepId: 'inner-final',
          stepName: 'Finalizado',
          agencyId: 'inner-agency',
          agentName: null,
          input: 'Finalize subagency',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:01:00.000Z',
        },
        {
          stepId: 'parent-work',
          stepName: 'Parent',
          agencyId: 'outer-agency',
          agentName: 'Parent',
          input: 'continue',
          status: 'running',
          attempt: 1,
          startedAt: '2026-09-02T11:02:00.000Z',
        },
      ],
      null,
    );

    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]).toMatchObject({ fromStepId: 'inner-work', targetStepId: 'inner-final' });
  });

  it('does not infer send_task inside a sub-agency invocation from records alone', () => {
    const invocationPath = [
      {
        agencyId: 'inner-agency',
        agencyName: 'Inner',
        wrapperStepId: 'delegate',
        wrapperStepName: 'Delegate',
        wrapperVisitId: 'visit-delegate',
        wrapperAttempt: 1,
      },
    ];
    const handoffs = extractSendTaskHandoffs(
      [],
      [
        {
          stepId: 'inner-work',
          stepName: 'Work',
          agencyId: 'inner-agency',
          agentName: 'Inner',
          input: 'task',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:00:00.000Z',
          invocationPath,
        },
        {
          stepId: 'inner-final',
          stepName: 'Finalizado',
          agencyId: 'inner-agency',
          agentName: null,
          input: 'Finalize subagency',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:01:00.000Z',
          invocationPath,
        },
      ],
      null,
    );

    expect(handoffs).toEqual([]);
  });

  it('synthesizes parallel continuation handoffs to the next root step', () => {
    const handoffs = extractSendTaskHandoffs(
      [],
      [
        {
          stepId: 'parallel',
          stepName: 'Paralelo',
          agentName: null,
          input: 'shared input',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:00:00.000Z',
        },
        {
          stepId: 'task-1',
          stepName: 'Tarefa 1',
          parentStepId: 'parallel',
          agentName: 'Agent A',
          input: 'shared input',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:01:00.000Z',
        },
        {
          stepId: 'task-2',
          stepName: 'Tarefa 2',
          parentStepId: 'parallel',
          agentName: 'Agent B',
          input: 'shared input',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:02:00.000Z',
        },
        {
          stepId: 'review',
          stepName: 'Avaliador',
          agentName: 'Reviewer',
          input: 'Resultados paralelos combinados',
          status: 'running',
          attempt: 1,
          startedAt: '2026-09-02T11:03:00.000Z',
        },
      ],
      null,
    );

    expect(handoffs).toEqual([
      expect.objectContaining({
        fromAgentName: 'Paralelo · Tarefa 1 + Tarefa 2',
        toAgentName: 'Reviewer',
        instruction: 'Resultados paralelos combinados',
        fromStepId: 'parallel',
        targetStepId: 'review',
      }),
    ]);
  });

  it('resolves terminal step names such as Finalizado', () => {
    expect(
      resolveHandoffTargetName(null, 'final', {
        stepId: 'final',
        stepName: 'Finalizado',
        agentName: null,
        input: '',
        status: 'completed',
      }),
    ).toBe('Finalizado');

    const handoffs = extractSendTaskHandoffs(
      [
        {
          id: 'message-1',
          stepId: 'review',
          createdAt: '2026-09-02T12:00:00.000Z',
          streamParts: [
            { type: 'tool-call', toolCallId: 'send-1', toolName: 'send_task', input: { instruction: 'Encerrar', targetStepId: 'final' } },
            { type: 'tool-result', toolCallId: 'send-1', toolName: 'send_task', output: { success: true } },
          ],
        },
      ],
      [{ stepId: 'final', stepName: 'Finalizado', agentName: null, input: 'Encerrar', status: 'completed', attempt: 1 }],
      null,
    );

    expect(handoffs[0]?.toAgentName).toBe('Finalizado');
  });

  it('does not synthesize parallel handoffs while children are still running', () => {
    const handoffs = extractSendTaskHandoffs(
      [],
      [
        {
          stepId: 'parallel',
          stepName: 'Paralelo',
          agentName: null,
          input: 'shared input',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:00:00.000Z',
        },
        {
          stepId: 'task-1',
          stepName: 'Tarefa 1',
          parentStepId: 'parallel',
          agentName: 'Agent A',
          input: 'shared input',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-09-02T11:01:00.000Z',
        },
        {
          stepId: 'task-2',
          stepName: 'Tarefa 2',
          parentStepId: 'parallel',
          agentName: 'Agent B',
          input: 'shared input',
          status: 'running',
          attempt: 1,
          startedAt: '2026-09-02T11:02:00.000Z',
        },
        {
          stepId: 'review',
          stepName: 'Avaliador',
          agentName: 'Reviewer',
          input: 'Resultados paralelos combinados',
          status: 'running',
          attempt: 1,
          startedAt: '2026-09-02T11:03:00.000Z',
        },
      ],
      null,
    );

    expect(handoffs).toEqual([]);
  });

  it('keeps record fallbacks when message handoffs use a different instruction on the same route', () => {
    const handoffs = extractSendTaskHandoffs(
      [
        {
          id: 'message-1',
          stepId: 'review',
          createdAt: '2026-09-02T12:00:00.000Z',
          streamParts: [
            { type: 'tool-call', toolCallId: 'send-1', toolName: 'send_task', input: { instruction: 'Revise', targetStepId: 'implement' } },
            { type: 'tool-result', toolCallId: 'send-1', toolName: 'send_task', output: { success: true } },
          ],
        },
      ],
      [
        { stepId: 'review', stepName: 'Review', agentName: 'Reviewer', input: 'task', status: 'completed', attempt: 1, startedAt: '2026-09-02T11:00:00.000Z' },
        {
          stepId: 'implement',
          stepName: 'Implement',
          agentName: 'Coder',
          input: 'Different instruction from records',
          status: 'running',
          attempt: 1,
          startedAt: '2026-09-02T11:05:00.000Z',
        },
      ],
      null,
    );

    expect(handoffs).toHaveLength(2);
    expect(handoffs.map((item) => item.instruction)).toEqual(['Different instruction from records', 'Revise']);
  });

  it('resolves Falha as the terminal destination name', () => {
    expect(
      resolveHandoffTargetName(null, 'fail', {
        stepId: 'fail',
        stepName: 'Falha',
        agentName: null,
        input: '',
        status: 'completed',
      }),
    ).toBe('Falha');
  });

  it('matches multi-attempt station send_task handoffs by timestamp instead of assigning attempt 1 to the latest attempt, and supports proxied execute_tools send_task', () => {
    const records = [
      {
        visitId: 'v-impl-1',
        stepId: 'impl',
        stepName: 'Implementador',
        agentName: 'EngineImplementer',
        input: 'Plan I20',
        status: 'completed' as const,
        attempt: 1,
        startedAt: '2026-12-27T18:06:43.000Z',
        completedAt: '2026-12-27T18:09:22.000Z',
      },
      {
        visitId: 'v-rev-1',
        stepId: 'rev',
        stepName: 'Reviewer',
        agentName: 'EngineReviewer',
        input: 'Check I20',
        status: 'completed' as const,
        attempt: 1,
        startedAt: '2026-12-27T18:11:00.000Z',
        completedAt: '2026-12-27T18:12:03.000Z',
      },
      {
        visitId: 'v-impl-2',
        stepId: 'impl',
        stepName: 'Implementador',
        agentName: 'EngineImplementer',
        input: 'Plan I25',
        status: 'completed' as const,
        attempt: 2,
        startedAt: '2026-12-27T18:47:03.000Z',
        completedAt: '2026-12-27T18:50:59.000Z',
      },
    ];
    const messages = [
      {
        id: 'm-impl-1',
        stepId: 'impl',
        createdAt: '2026-12-27T18:09:22.000Z',
        streamParts: [
          { type: 'tool-call', toolCallId: 'call-i20', toolName: 'send_task', input: { instruction: 'Check I20', targetStepId: 'Reviewer' } },
          { type: 'tool-result', toolCallId: 'call-i20', toolName: 'send_task', output: { success: true } },
        ],
      },
      {
        id: 'm-impl-2',
        stepId: 'impl',
        createdAt: '2026-12-27T18:50:59.000Z',
        streamParts: [
          {
            type: 'tool-call',
            toolCallId: 'call-i25',
            toolName: 'execute_tools',
            input: { name: 'send_task', args: { instruction: 'Check I25', targetStepId: 'Reviewer' } },
          },
          { type: 'tool-result', toolCallId: 'call-i25', toolName: 'execute_tools', output: { success: true } },
        ],
      },
    ];

    const handoffs = extractSendTaskHandoffs(messages, records, null);
    const i20 = handoffs.find((h) => h.instruction === 'Check I20');
    const i25 = handoffs.find((h) => h.instruction === 'Check I25');

    expect(i20).toMatchObject({ fromStepId: 'impl', targetStepId: 'rev', attempt: 1, toAgentName: 'EngineReviewer' });
    expect(i25).toMatchObject({ fromStepId: 'impl', targetStepId: 'rev', attempt: 2, toAgentName: 'EngineReviewer' });
  });
});
