import { describe, expect, it } from 'bun:test';
import { JournalRetainedParts, JournalTranscriptRetention } from '@/server/lilka/messages/domain/services/journal-transcript-retention';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';

it('accepts tool-only acknowledged routing after a rejected tool call without erasing its trace', () => {
  const adapter = Object.create(AiAdapter.prototype) as any;
  const parts = [
    { type: 'tool-result', toolName: 'write_operational_memory', toolCallId: 'rejected', output: { success: false, error: 'Scope mismatch' } },
    { type: 'tool-call', toolName: 'send_task', toolCallId: 'route', input: {} },
    { type: 'tool-result', toolName: 'send_task', toolCallId: 'route', output: { success: true } },
  ];
  expect(() => adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'fixture' }, { accumulatedText: '', streamParts: parts })).not.toThrow();
  expect(parts[0].output?.error).toBe('Scope mismatch');
  expect(parts).toHaveLength(3);
});

it('does not hide rejected handoff, stream failure or explicit cancellation', () => {
  const adapter = Object.create(AiAdapter.prototype) as any;
  const parts = [
    { type: 'tool-call', toolName: 'send_task', toolCallId: 'route', input: {} },
    { type: 'tool-result', toolName: 'send_task', toolCallId: 'route', output: { success: false, error: 'Rejected route' } },
  ];
  expect(() => adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'fixture' }, { accumulatedText: '', streamParts: parts })).toThrow(
    'Rejected route',
  );
  parts[1].output = { success: true, error: '' };
  expect(() =>
    adapter.assertMeaningfulGeneration(
      { taskId: 'task' },
      { name: 'fixture' },
      { accumulatedText: '', streamParts: [...parts, { type: 'error', error: new Error('transport failed') }] },
    ),
  ).toThrow('transport failed');
  expect(() =>
    adapter.assertMeaningfulGeneration(
      { taskId: 'task', abortSignal: AbortSignal.abort(new Error('cancelled')) },
      { name: 'fixture' },
      { accumulatedText: '', streamParts: parts },
    ),
  ).toThrow('cancelled');
});

it('CRU-22 preserves a child control result but never hides a subsequent stream failure', () => {
  const adapter = Object.create(AiAdapter.prototype) as any;
  const params = { childExecution: { delegation: 'caller' } };
  const parts = [{ type: 'tool-call', toolName: 'submit_result', toolCallId: 'result', input: { result: 'done' } }];
  expect(() => adapter.assertMeaningfulGeneration(params, { name: 'child' }, { accumulatedText: '', streamParts: parts })).not.toThrow();
  expect(() =>
    adapter.assertMeaningfulGeneration(
      params,
      { name: 'child' },
      { accumulatedText: 'partial', streamParts: [...parts, { type: 'error', error: new Error('child failed') }] },
    ),
  ).toThrow('child failed');
});

describe('G10: send_task via execute_tools and recovered early tool failures', () => {
  it('accepts send_task invoked via execute_tools with a correlated successful result after an earlier tool failure', () => {
    const adapter = Object.create(AiAdapter.prototype) as any;
    const parts = [
      { type: 'tool-call', toolName: 'execute_tools', toolCallId: 'step-1', input: { name: 'file_read', args: { path: 'HACKING.adoc' } } },
      {
        type: 'tool-result',
        toolName: 'execute_tools',
        toolCallId: 'step-1',
        output: { success: false, code: 'TOOL_NOT_FOUND', error: 'ENOENT: HACKING.adoc' },
      },
      {
        type: 'tool-call',
        toolName: 'execute_tools',
        toolCallId: 'route-1',
        input: { name: 'send_task', args: { targetStepId: 'final', instruction: 'done' } },
      },
      { type: 'tool-result', toolName: 'execute_tools', toolCallId: 'route-1', output: { success: true } },
    ];
    expect(() => adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'station' }, { accumulatedText: '', streamParts: parts })).not.toThrow();
  });

  it('rejects a lone failed send_task invoked via execute_tools when no other tool succeeded', () => {
    const adapter = Object.create(AiAdapter.prototype) as any;
    const parts = [
      { type: 'tool-call', toolName: 'execute_tools', toolCallId: 'route-1', input: { name: 'send_task', args: { targetStepId: 'bad', instruction: 'done' } } },
      { type: 'tool-result', toolName: 'execute_tools', toolCallId: 'route-1', output: { success: false, error: 'Rejected route' } },
    ];
    expect(() => adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'station' }, { accumulatedText: '', streamParts: parts })).toThrow(
      'Tool "execute_tools" failed: Rejected route',
    );
  });

  it('does not abort a station after a recovered step-1 file_read failure followed by subsequent successful tool calls and empty prose', () => {
    const adapter = Object.create(AiAdapter.prototype) as any;
    const parts: Array<Record<string, unknown>> = [
      { type: 'tool-call', toolName: 'execute_tools', toolCallId: 'c-1', input: { name: 'file_read', args: { path: 'HACKING.adoc' } } },
      { type: 'tool-result', toolName: 'execute_tools', toolCallId: 'c-1', output: { success: false, code: 'TOOL_NOT_FOUND', error: 'ENOENT: HACKING.adoc' } },
    ];
    for (let i = 2; i <= 87; i += 1) {
      parts.push({ type: 'tool-call', toolName: 'execute_tools', toolCallId: `c-${i}`, input: { name: 'run_shell', args: { command: `step ${i}` } } });
      parts.push({ type: 'tool-result', toolName: 'execute_tools', toolCallId: `c-${i}`, output: { exitCode: 0, stdout: 'ok' } });
    }
    expect(() => adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'ocaml-fixer' }, { accumulatedText: '', streamParts: parts })).not.toThrow();
  });

  it('does not abort on a step-1 tool-error after JournalRetainedParts externalizes subsequent successful tool results', () => {
    const adapter = Object.create(AiAdapter.prototype) as any;
    const retention = new JournalTranscriptRetention(1024);
    const parts = new JournalRetainedParts(retention);
    parts.push({ type: 'tool-error', toolName: 'file_read', toolCallId: 'c-1', error: new Error('HACKING.adoc missing') });
    parts.push({ type: 'tool-call', toolName: 'run_shell', toolCallId: 'c-2', input: { command: 'make test' } });
    parts.push({ type: 'tool-result', toolName: 'run_shell', toolCallId: 'c-2', output: { stdout: 'x'.repeat(2048) } });

    expect(retention.externalized).toBe(true);
    expect(parts.map((part) => part.type)).toEqual(['tool-error']);
    expect(() => adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'station' }, { accumulatedText: '', streamParts: parts })).not.toThrow();
  });

  it('still throws the terminal tool failure in English when every tool call fails (with or without reasoning / retention)', () => {
    const adapter = Object.create(AiAdapter.prototype) as any;
    const allFailed = [
      { type: 'reasoning-delta', text: 'Let me inspect the workspace.' },
      { type: 'tool-call', toolName: 'file_read', toolCallId: 'c-1', input: { path: 'a.txt' } },
      { type: 'tool-result', toolName: 'file_read', toolCallId: 'c-1', output: { success: false, error: 'first error' } },
      { type: 'tool-call', toolName: 'run_shell', toolCallId: 'c-2', input: { command: 'bad' } },
      { type: 'tool-error', toolName: 'run_shell', toolCallId: 'c-2', error: new Error('terminal crash') },
    ];
    expect(() => adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'station' }, { accumulatedText: '', streamParts: allFailed })).toThrow(
      'Tool "run_shell" failed: terminal crash',
    );

    const retention = new JournalTranscriptRetention(1024);
    const retainedOnlyFailure = new JournalRetainedParts(retention);
    retainedOnlyFailure.push({ type: 'tool-error', toolName: 'file_read', toolCallId: 'c-1', error: new Error('unrecovered error') });
    expect(() =>
      adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'station' }, { accumulatedText: '', streamParts: retainedOnlyFailure }),
    ).toThrow('Tool "file_read" failed: unrecovered error');
  });

  it('preserves completed work when earlier tools succeeded even if a trailing tool call fails with empty prose', () => {
    const adapter = Object.create(AiAdapter.prototype) as any;
    const parts = [
      { type: 'tool-call', toolName: 'file_edit', toolCallId: 'c-1', input: { path: 'gc.c' } },
      { type: 'tool-result', toolName: 'file_edit', toolCallId: 'c-1', output: { updated: true } },
      { type: 'tool-call', toolName: 'file_read', toolCallId: 'c-2', input: { path: 'missing.txt' } },
      { type: 'tool-result', toolName: 'file_read', toolCallId: 'c-2', output: { success: false, error: 'ENOENT' } },
    ];
    expect(() => adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'station' }, { accumulatedText: '', streamParts: parts })).not.toThrow();
  });

  it('uses English empty-response errors for both task and non-task runs', () => {
    const adapter = Object.create(AiAdapter.prototype) as any;
    expect(() => adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'worker' }, { accumulatedText: '', streamParts: [] })).toThrow(
      'Agent "worker" returned an empty response during task execution.',
    );
    expect(() => adapter.assertMeaningfulGeneration({}, { name: 'assistant' }, { accumulatedText: '', streamParts: [] })).toThrow(
      'Agent "assistant" was interrupted or returned no response.',
    );
  });
});
