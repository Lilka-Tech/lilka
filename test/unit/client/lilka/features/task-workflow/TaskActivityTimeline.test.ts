import { describe, expect, test } from 'bun:test';
import type { AgentMsgPart } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import {
  eventLabel,
  mergeNarrativeParts,
  mergeTraceDetails,
  resolveEventSnapshot,
  resolveTimelineRecord,
  toolEventCorrelationKey,
} from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskActivityTimeline';

describe('TaskActivityTimeline', () => {
  test('labels context compression as its own activity lifecycle', () => {
    expect(eventLabel('context.compaction.started')).toBe('Compressão de contexto iniciada');
    expect(eventLabel('context.compaction.completed')).toBe('Compressão de contexto concluída');
    expect(eventLabel('context.compaction.failed')).toBe('Compressão de contexto falhou');
  });

  test('merges narrative blocks split by persisted tool calls into one response', () => {
    const parts: AgentMsgPart[] = [
      { type: 'text', text: 'Primeiro parágrafo.' },
      { type: 'tool-call', toolCall: { name: 'run_shell', input: '{}' } },
      { type: 'text', text: '\nSegundo parágrafo.' },
      { type: 'text', text: '\n\nTerceiro parágrafo.' },
    ];

    expect(mergeNarrativeParts(parts)).toEqual([{ type: 'text', text: 'Primeiro parágrafo.\n\nSegundo parágrafo.\n\nTerceiro parágrafo.' }]);
  });

  test('keeps reasoning separate from the final response', () => {
    const parts: AgentMsgPart[] = [
      { type: 'reasoning', text: 'Análise.' },
      { type: 'text', text: 'Resposta.' },
    ];

    expect(mergeNarrativeParts(parts)).toEqual(parts);
  });

  test('recovers a legacy tool call id from its source reference', () => {
    expect(
      toolEventCorrelationKey({
        toolCallId: null,
        sourceReference: 'stream:tool-result:sQwAqSqbfhjLj384FuxnZ99tiybOQs8e',
        payload: { toolName: 'run_shell' },
      }),
    ).toBe('sQwAqSqbfhjLj384FuxnZ99tiybOQs8e');
  });

  test('correlates a prepared model request with the complete context snapshot', () => {
    const event = {
      id: 'prepared-event',
      sequence: 4,
      type: 'model.request.prepared',
      modelCallId: 'model-call-1',
      occurredAt: '2026-09-01T21:39:28.139Z',
    };
    const snapshot = {
      id: 'snapshot-1',
      modelCallId: 'model-call-1',
      requestPreparedEventId: 'prepared-event',
      transportCaptureLevel: 'logical_only' as const,
      context: { systemPrompt: 'instruções', messages: [{ role: 'user', content: 'teste' }] },
      createdAt: '2026-09-01T21:39:28.138Z',
    };

    expect(resolveEventSnapshot(event, [snapshot])).toEqual(snapshot);
  });

  test('merges every journal from the task in chronological order', () => {
    const result = mergeTraceDetails([
      {
        events: [{ id: 'new', sequence: 1, type: 'task.started', occurredAt: '2026-09-01T21:39:28.088Z' }],
        snapshots: [],
      },
      {
        events: [{ id: 'old', sequence: 6, type: 'execution.abandoned', occurredAt: '2026-09-01T21:39:28.079Z' }],
        snapshots: [{ id: 'old-snapshot', context: {}, createdAt: '2026-09-01T21:38:23.450Z' }],
      },
    ]);

    expect(result.events.map((event) => event.id)).toEqual(['old', 'new']);
    expect(result.snapshots.map((snapshot) => snapshot.id)).toEqual(['old-snapshot']);
  });

  test('assigns legacy model requests to the matching attempt time window', () => {
    const records = [
      {
        stepId: 'step-1',
        stepName: 'Avaliador',
        input: 'primeira',
        status: 'completed' as const,
        attempt: 1,
        startedAt: '2026-08-19T00:27:53.307Z',
        completedAt: '2026-08-19T02:27:02.202Z',
      },
      {
        stepId: 'step-1',
        stepName: 'Avaliador',
        input: 'segunda',
        status: 'completed' as const,
        attempt: 2,
        startedAt: '2026-08-19T02:27:02.213Z',
        completedAt: '2026-08-19 04:14:36',
      },
    ];

    expect(resolveTimelineRecord({ stepId: 'step-1', occurredAt: new Date('2026-08-19T00:27:53.345Z') }, records)?.attempt).toBe(1);
    expect(resolveTimelineRecord({ stepId: 'step-1', occurredAt: new Date('2026-08-19T02:27:02.253Z') }, records)?.attempt).toBe(2);
    expect(resolveTimelineRecord({ stepId: 'step-1', occurredAt: new Date('2026-08-19T04:14:36.150Z') }, records)?.attempt).toBe(2);
  });

  test('uses the message attempt hint when legacy timestamps only have second precision', () => {
    const records = [1, 2].map((attempt) => ({
      stepId: 'step-1',
      stepName: 'Avaliador',
      input: `tentativa ${attempt}`,
      status: 'completed' as const,
      attempt,
    }));

    expect(resolveTimelineRecord({ stepId: 'step-1', attemptHint: 1, occurredAt: new Date('2026-08-19T02:27:02Z') }, records)?.attempt).toBe(1);
    expect(resolveTimelineRecord({ stepId: 'step-1', attemptHint: 2, occurredAt: new Date('2026-08-19T02:27:02Z') }, records)?.attempt).toBe(2);
  });
});
