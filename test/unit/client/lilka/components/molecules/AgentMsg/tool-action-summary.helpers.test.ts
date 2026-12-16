import { describe, expect, it } from 'bun:test';
import { segmentExecutionParts } from '@/client/lilka/components/molecules/AgentMsg/ExecutionPresentation';
import {
  classifyToolAction,
  isInternalTelemetryPart,
  isPromotedFileEditPart,
  summarizeActivitySegment,
} from '@/client/lilka/components/molecules/AgentMsg/tool-action-summary.helpers';

describe('tool action summary helpers', () => {
  it('classifies tool calls and extracts concise human targets', () => {
    expect(
      classifyToolAction({
        id: 't1',
        name: 'read_file',
        input: JSON.stringify({ path: '/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/home/HomePage.tsx', startLine: 1, endLine: 75 }),
      }),
    ).toEqual({ category: 'read', target: '…/home/HomePage.tsx (L1–75)' });

    expect(
      classifyToolAction({
        id: 't2',
        name: 'run_command',
        input: JSON.stringify({ command: 'bun test --isolate test/unit/client/lilka/features/home/lilkagent-onboarding.helpers.test.ts' }),
      }),
    ).toEqual({ category: 'shell', target: 'bun test --isolate test/unit/client/lilka/features/home/lilkagent-onboa…' });

    expect(
      classifyToolAction({
        id: 't3',
        name: 'search_files',
        input: JSON.stringify({ query: 'isProviderReady', path: 'src/client/lilka' }),
      }),
    ).toEqual({ category: 'search', target: '"isProviderReady" · src/client/lilka' });
  });

  it('promotes structured file edits to foreground while grouping consecutive read/shell steps separately from reasoning', () => {
    const parts = [
      { type: 'reasoning' as const, text: 'Checking file before edit' },
      { type: 'tool-call' as const, toolCall: { id: 'r1', name: 'read_file', input: '{"path":"src/a.ts"}', out: 'ok', status: 'done' as const } },
      { type: 'tool-call' as const, toolCall: { id: 'r2', name: 'run_command', input: '{"command":"bun test"}', out: 'ok', status: 'done' as const } },
      {
        type: 'tool-call' as const,
        toolCall: {
          id: 'e1',
          name: 'edit_file',
          input: JSON.stringify({ Path: 'src/a.ts', Target: 'const x = 1;', Replacement: 'const x = 2;' }),
          out: '{"applied":1}',
          status: 'done' as const,
        },
      },
      { type: 'text' as const, text: 'Updated x.' },
    ];

    expect(isPromotedFileEditPart(parts[1])).toBe(false);
    expect(isPromotedFileEditPart(parts[3])).toBe(true);

    const segments = segmentExecutionParts(parts);
    expect(segments.map((segment) => segment.kind)).toEqual(['foreground', 'activity', 'foreground', 'foreground']);
    expect(segments[0]?.kind === 'foreground' ? segments[0].part.type : null).toBe('reasoning');
    expect(segments[1]?.kind === 'activity' ? segments[1].parts.map((p) => p.type) : []).toEqual(['tool-call', 'tool-call']);
    expect(segments[2]?.kind === 'foreground' && segments[2].part.type === 'tool-call' ? segments[2].part.toolCall.id : null).toBe('e1');
  });

  it('summarizes activity segment counts and identifies non-error internal telemetry', () => {
    const stats = summarizeActivitySegment([
      { type: 'reasoning', text: 'Plan' },
      { type: 'tool-call', toolCall: { id: '1', name: 'read_file', input: '{"path":"a.ts"}', status: 'done' } },
      { type: 'tool-call', toolCall: { id: '2', name: 'read_file', input: '{"path":"b.ts"}', status: 'done' } },
      { type: 'tool-call', toolCall: { id: '3', name: 'run_command', input: '{"command":"rg foo"}', status: 'error', errorMessage: 'not found' } },
    ]);
    expect(stats).toEqual({
      readCount: 2,
      editCount: 0,
      shellCount: 1,
      searchCount: 0,
      webCount: 0,
      otherToolCount: 0,
      hasReasoning: true,
      errorCount: 1,
      totalTools: 3,
    });

    expect(
      isInternalTelemetryPart({
        type: 'activity',
        activity: {
          id: 'c1',
          kind: 'cognitive-operation',
          status: 'done',
          payload: { operation: 'tool_selection', source: 'explicit', outcome: 'completed' },
        },
      }),
    ).toBe(true);
    expect(
      isInternalTelemetryPart({
        type: 'activity',
        activity: {
          id: 'c2',
          kind: 'cognitive-operation',
          status: 'error',
          payload: { operation: 'tool_selection', source: 'explicit', outcome: 'rejected' },
        },
      }),
    ).toBe(false);
  });
});
