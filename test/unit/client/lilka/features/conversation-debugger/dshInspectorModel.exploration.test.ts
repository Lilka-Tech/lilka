import { describe, expect, it } from 'bun:test';
import { buildDshInspectorTimeline } from '@/client/lilka/features/conversation-debugger/dshInspectorModel';

describe('buildDshInspectorTimeline System 1 exploration trace expansion', () => {
  it('expands decision_explore trace entries into child timeline nodes and redacts secrets', () => {
    const t0 = '2026-12-16T19:00:00.000Z';
    const t1 = '2026-12-16T19:00:01.000Z';

    const model = buildDshInspectorTimeline({
      events: [
        {
          id: 'evt-1',
          sequence: 1,
          type: 'tool.result',
          occurredAt: t1,
          toolCallId: 'tc-explore-1',
          payload: {
            toolName: 'decision_explore',
            input: { objective: 'Investigate checkout errors' },
            output: {
              status: 'completed',
              stopReason: 'stop_confidence_reached',
              trace: [
                {
                  sequence: 1,
                  step: 0,
                  kind: 'bootstrap',
                  toolId: 'mcp',
                  durationMs: 42,
                  outcome: 'mcp_catalogs:2,tools:4',
                },
                {
                  sequence: 2,
                  step: 0,
                  kind: 'decision_pass',
                  selectedOptionId: 't:0',
                  confidence: 0.78,
                  stopProbability: 0.22,
                  durationMs: 31,
                  outcome: 't:0',
                },
                {
                  sequence: 3,
                  step: 1,
                  kind: 'probe',
                  toolId: 'dd_search_logs',
                  beamSize: 2,
                  durationMs: 118,
                  outcome: 'ok:ev:1 token=sk-secret-1234567890abcdef',
                },
              ],
            },
          },
        },
      ],
      messages: [
        {
          id: 'm-1',
          role: 'user',
          content: 'Check errors',
          createdAt: t0,
        },
      ],
    });

    const toolNode = model.nodes.find((n) => n.kind === 'tool' && n.tool?.toolName === 'decision_explore');
    expect(toolNode).toBeDefined();
    expect(toolNode?.badgeText).toContain('S1 · 3 trace');
    expect(toolNode?.children).toHaveLength(3);
    expect(toolNode?.children?.[1]?.badgeText).toContain('conf 78%');
    expect(toolNode?.children?.[1]?.badgeText).toContain('stop 22%');
    expect(toolNode?.children?.[2]?.title).toContain('dd_search_logs');
    expect(toolNode?.children?.[2]?.subtitle).not.toContain('sk-secret-1234567890abcdef');
  });
});
