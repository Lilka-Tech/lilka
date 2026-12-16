import { describe, expect, it } from 'bun:test';
import {
  type LilkaContextSnapshotLike,
  type LilkaResponsePartBatchLike,
  type LilkaTraceEventLike,
  lilkaTraceToAgentPrismSpans,
} from '@/client/lilka/features/conversation-debugger/lilkaTraceToAgentPrism';

describe('lilkaTraceToAgentPrismSpans', () => {
  it('correlates model calls with ContextSnapshot input, ResponsePartBatch reasoning/output, child tools and redacts secrets', () => {
    const secret = 'sk-trace-secret-value-12345';
    const events: LilkaTraceEventLike[] = [
      {
        id: 'ev-1',
        sequence: 1,
        type: 'model.request.prepared',
        modelCallId: 'mc-1',
        payload: { model: 'claude-sonnet-4' },
        occurredAt: '2026-12-15T10:00:00.000Z',
      },
      {
        id: 'ev-2',
        sequence: 2,
        type: 'tool.call.started',
        modelCallId: 'mc-1',
        toolCallId: 'tc-1',
        payload: { toolName: 'read_file', input: { path: 'README.md', token: secret } },
        occurredAt: '2026-12-15T10:00:01.000Z',
      },
      {
        id: 'ev-3',
        sequence: 3,
        type: 'tool.call.completed',
        modelCallId: 'mc-1',
        toolCallId: 'tc-1',
        payload: { toolName: 'read_file', output: { ok: true, leaked: secret } },
        occurredAt: '2026-12-15T10:00:02.000Z',
      },
      {
        id: 'ev-4',
        sequence: 4,
        type: 'model.response.completed',
        modelCallId: 'mc-1',
        payload: { usage: { inputTokens: 400, outputTokens: 120, costUsd: 0.002 } },
        occurredAt: '2026-12-15T10:00:03.000Z',
      },
    ];

    const snapshots: LilkaContextSnapshotLike[] = [
      {
        id: 'snap-1',
        modelCallId: 'mc-1',
        requestPreparedEventId: 'ev-1',
        transportCaptureLevel: 'normalized_request',
        context: { messages: [{ role: 'user', content: `Hello with ${secret}` }] },
        createdAt: '2026-12-15T10:00:00.000Z',
      },
    ];

    const batches: LilkaResponsePartBatchLike[] = [
      {
        id: 'b-1',
        modelCallId: 'mc-1',
        partIndexStart: 0,
        partIndexEnd: 1,
        bodyState: 'available',
        parts: [
          { partIndex: 0, type: 'reasoning', occurredAt: '2026-12-15T10:00:00.500Z', payload: { text: 'Inspecting README first' } },
          { partIndex: 1, type: 'text', occurredAt: '2026-12-15T10:00:02.800Z', payload: { text: 'Done reading README.' } },
        ],
      },
    ];

    const spans = lilkaTraceToAgentPrismSpans({ events, snapshots, responsePartBatches: batches });

    expect(spans).toHaveLength(1);
    const llm = spans[0]!;
    expect(llm.type).toBe('llm_call');
    expect(llm.title).toContain('claude-sonnet-4');
    expect(llm.input).toContain('Hello with');
    expect(llm.input).not.toContain(secret);
    expect(llm.output).toBe('Done reading README.');
    expect(llm.reasoning?.content).toBe('Inspecting README first');
    expect(llm.tokenUsage?.input?.tokens).toBe(400);
    expect(llm.tokenUsage?.output?.tokens).toBe(120);
    expect(llm.children).toHaveLength(1);
    expect(llm.children?.[0]?.title).toBe('read_file');
    expect(llm.children?.[0]?.input).not.toContain(secret);
    expect(llm.children?.[0]?.output).not.toContain(secret);
  });

  it('nests llm_call spans under Station spans when StepExecutionRecords are provided', () => {
    const spans = lilkaTraceToAgentPrismSpans({
      records: [
        {
          visitId: 'v1',
          stepId: 's-1',
          stepName: 'Architecture Plan',
          agentName: 'Architect',
          input: 'Plan API',
          output: 'API planned',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-12-15T10:00:00.000Z',
          completedAt: '2026-12-15T10:00:05.000Z',
        },
      ],
      events: [
        {
          id: 'ev-1',
          sequence: 1,
          type: 'model.request.prepared',
          stepId: 's-1',
          modelCallId: 'mc-1',
          payload: { model: 'gpt-5' },
          occurredAt: '2026-12-15T10:00:01.000Z',
        },
      ],
    });

    expect(spans).toHaveLength(1);
    expect(spans[0]?.type).toBe('agent_invocation');
    expect(spans[0]?.title).toBe('Architecture Plan (Architect)');
    expect(spans[0]?.children).toHaveLength(1);
    expect(spans[0]?.children?.[0]?.type).toBe('llm_call');
  });
});
