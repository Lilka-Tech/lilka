import { describe, expect, it } from 'bun:test';
import { buildDshInspectorTimeline } from '@/client/lilka/features/conversation-debugger/dshInspectorModel';

describe('buildDshInspectorTimeline', () => {
  it('orders hook before/after events, correlates model request JSON by modelCallId or snapshotId, and links tool hooks', () => {
    const t0 = '2026-12-15T14:00:00.000Z';
    const t1 = '2026-12-15T14:00:00.025Z';
    const t2 = '2026-12-15T14:00:00.120Z';
    const t3 = '2026-12-15T14:00:00.400Z';
    const t4 = '2026-12-15T14:00:00.450Z';
    const t5 = '2026-12-15T14:00:00.900Z';

    const model = buildDshInspectorTimeline({
      events: [
        {
          id: 'ev-hook-1',
          sequence: 1,
          type: 'hook.action.completed',
          occurredAt: t1,
          payload: {
            event: 'user_message_before',
            timingMs: 18,
            executor: 'dotagents-ts',
            sourceScope: 'dotagents',
            metadata: {
              inspection: {
                hookRef: '.agents/hooks/user_message_before/inject_project_brief.ts',
                hookName: 'inject_project_brief',
                eventName: 'user_message_before',
                outcome: 'injected',
                before: { prompt: 'Run audit', contextSections: { instructions: [] } },
                after: { prompt: 'Run audit', contextSections: { instructions: ['Follow strict rules'] } },
                mutations: [{ kind: 'context.append', section: 'instructions', content: 'Follow strict rules', charsAdded: 19 }],
              },
            },
          },
        },
        {
          id: 'ev-req-1',
          sequence: 2,
          type: 'model.request',
          occurredAt: t2,
          modelCallId: 'call-1',
          payload: { snapshotId: 'snap-1', model: 'claude-sonnet-4' },
        },
        {
          id: 'ev-tool-hook',
          sequence: 3,
          type: 'hook.action.completed',
          occurredAt: t3,
          toolCallId: 'tc-1',
          payload: {
            event: 'tool_calling_before',
            timingMs: 5,
            executor: 'dotagents-ts',
            metadata: {
              inspection: {
                hookRef: '.agents/hooks/tool_calling_before/guard_destructive_shell.ts',
                hookName: 'guard_destructive_shell',
                eventName: 'tool_calling_before',
                outcome: 'passed',
                before: { toolName: 'read_file', toolInput: { path: 'src/index.ts' } },
                after: { toolName: 'read_file', toolInput: { path: 'src/index.ts' } },
                mutations: [],
              },
            },
          },
        },
        {
          id: 'ev-tool-1',
          sequence: 4,
          type: 'tool.call',
          occurredAt: t4,
          modelCallId: 'call-1',
          toolCallId: 'tc-1',
          payload: { toolName: 'read_file', input: { path: 'src/index.ts' }, output: { lines: 42 } },
        },
        {
          id: 'ev-resp-1',
          sequence: 5,
          type: 'model.completed',
          occurredAt: t5,
          modelCallId: 'call-1',
          payload: { model: 'claude-sonnet-4', usage: { inputTokens: 1200, outputTokens: 300, totalTokens: 1500, costUsd: 0.012 } },
        },
      ],
      snapshots: [
        {
          id: 'snap-1',
          modelCallId: 'call-1',
          transportCaptureLevel: 'logical_only',
          createdAt: t0,
          context: {
            modelInput: {
              systemPrompt: 'System prompt + Follow strict rules',
              messages: [{ role: 'user', content: 'Run audit' }],
              tools: [{ name: 'read_file', description: 'Reads a file' }],
            },
            requestMetadata: {
              model: { name: 'claude-sonnet-4' },
              prompt: { original: 'Run audit', effective: 'Run audit' },
            },
          },
        },
      ],
      responsePartBatches: [
        {
          id: 'batch-1',
          modelCallId: 'call-1',
          messageId: 'msg-assistant-1',
          partIndexStart: 0,
          partIndexEnd: 1,
          bodyState: 'available',
          parts: [
            { partIndex: 0, type: 'reasoning-delta', occurredAt: t4, payload: { text: 'Thinking step' } },
            { partIndex: 1, type: 'text-delta', occurredAt: t5, payload: { text: 'Audit complete.' } },
          ],
        },
      ],
      focusMessageId: 'msg-assistant-1',
    });

    expect(model.stats.hookCount).toBe(2);
    expect(model.stats.mutatedHookCount).toBe(1);
    expect(model.stats.llmCount).toBe(1);
    expect(model.stats.toolCount).toBe(1);
    expect(model.stats.totalTokens).toBe(1500);
    expect(model.initialSelectedId).toBe('llm:call-1');

    const firstHook = model.nodes[0]!;
    expect(firstHook.kind).toBe('hook');
    expect(firstHook.hook?.injectedCharsTotal).toBe(19);
    expect(firstHook.hook?.before).toEqual({ prompt: 'Run audit', contextSections: { instructions: [] } });
    expect(firstHook.hook?.after).toEqual({ prompt: 'Run audit', contextSections: { instructions: ['Follow strict rules'] } });

    const llmNode = model.nodes.find((n) => n.kind === 'llm')!;
    expect(llmNode.llm?.systemPrompt).toBe('System prompt + Follow strict rules');
    expect(llmNode.llm?.messages).toHaveLength(1);
    expect(llmNode.llm?.tools).toHaveLength(1);
    expect(llmNode.llm?.reasoningText).toBe('Thinking step');
    expect(llmNode.llm?.outputText).toBe('Audit complete.');
    expect(llmNode.children?.[0]?.tool?.relatedHookIds).toEqual(['hook:ev-tool-hook']);
  });

  it('synthesizes a DSH timeline node from task summary when no runtime traces or messages exist', () => {
    const model = buildDshInspectorTimeline({
      events: [],
      snapshots: [],
      records: [],
      messages: [],
      task: {
        id: 'task-imported-1',
        status: 'completed',
        input: 'Implement feature X',
        output: 'All stations passed.',
        createdAt: '2026-12-12T16:00:00.000Z',
        updatedAt: '2026-12-12T16:10:00.000Z',
      },
    });
    expect(model.nodes).toHaveLength(1);
    expect(model.nodes[0]?.kind).toBe('llm');
    expect(model.nodes[0]?.llm?.promptOriginal).toBe('Implement feature X');
    expect(model.nodes[0]?.llm?.outputText).toBe('All stations passed.');
    expect(model.nodes[0]?.llm?.requestJson).not.toBeNull();
  });
});
