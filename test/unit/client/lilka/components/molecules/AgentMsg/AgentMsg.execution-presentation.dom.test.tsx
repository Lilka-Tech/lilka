import { describe, expect, it, mock } from 'bun:test';
import { createStreamUiState, reduceStreamEventState } from '@/client/lilka/utils/stream-event-state';
import type { CognitiveOperationChunk } from '@/server/shared/types/cognitive-operation-event';
import { renderWithProviders, useClientDom } from '../../../../../../harnesses/client-dom.harness';

function activityToggles(container: ParentNode) {
  return [...container.querySelectorAll('button')].filter((button) => button.getAttribute('aria-label')?.toLowerCase().includes('activity details'));
}

const cognitiveSelected: CognitiveOperationChunk = {
  type: 'cognitive-operation',
  eventId: 'memory-completed',
  payload: {
    operation: 'memory_selection',
    engine: { kind: 'model', id: '00000000-0000-4000-8000-000000000001' },
    engineName: 'Local selector',
    source: 'explicit',
    outcome: 'completed',
    summary: '2 validated selections',
  },
};

const cognitiveFallback: CognitiveOperationChunk = {
  type: 'cognitive-operation',
  eventId: 'tool-fallback',
  payload: {
    operation: 'tool_selection',
    engine: cognitiveSelected.payload.engine,
    engineName: 'Local selector',
    destination: { kind: 'model', id: '00000000-0000-4000-8000-000000000002' },
    destinationName: 'Local writer',
    source: 'explicit',
    outcome: 'fallback',
    reason: 'timeout',
  },
};

describe('AgentMsg execution presentation', () => {
  const dom = useClientDom();

  it('groups consecutive tool calls in one activity dropdown while keeping reasoning collapsible and text visible', async () => {
    const [{ AgentMsg }, { ConversationPresentationProvider }] = await Promise.all([
      import('@/client/lilka/components/molecules/AgentMsg'),
      import('@/client/lilka/contexts/ConversationPresentationContext'),
    ]);

    const makeParts = (streaming: boolean): any[] => [
      { type: 'reasoning', text: 'BACKEND_REASONING', isActive: streaming },
      { type: 'tool-call', toolCall: { id: 'tool-a', name: 'read_file', input: '{}', out: 'OK', status: 'done' } },
      { type: 'tool-call', toolCall: { id: 'tool-b', name: 'failed_read', input: '{}', out: '{"error":"File missing"}', status: 'error' } },
      { type: 'text', text: 'FINAL_RESPONSE' },
    ];

    const renderMsg = (streaming = false) => (
      <ConversationPresentationProvider principal="summary-test">
        <AgentMsg
          agentName="QA"
          agentColor="red"
          agentAvatar="Q"
          body="FINAL_RESPONSE"
          parts={makeParts(streaming)}
          activitySummary="Reviewed the repository and validated the result"
          duration="8.0s"
          executionKey="A:chat:run"
          executionStatus={streaming ? 'running' : 'completed'}
          isStreaming={streaming}
        />
      </ConversationPresentationProvider>
    );

    const view = await renderWithProviders(renderMsg(false), { strictTrpc: false });
    expect(view.container.querySelector('[aria-label="Execution controls"]')).toBeNull();
    expect(view.container.textContent).not.toContain('Expand all');
    expect(view.container.textContent).toContain('FINAL_RESPONSE');
    expect(view.container.textContent).not.toContain('BACKEND_REASONING');
    expect(view.container.textContent).not.toContain('Failed Read');
    expect(activityToggles(view.container)).toHaveLength(1);

    const reasoningToggle = view.container.querySelector<HTMLButtonElement>('[data-reasoning-part] > button');
    expect(reasoningToggle).not.toBeNull();
    expect(reasoningToggle?.getAttribute('aria-expanded')).toBe('false');
    await view.click(reasoningToggle!);
    expect(view.container.textContent).toContain('BACKEND_REASONING');

    const activityToggle = activityToggles(view.container)[0];
    expect(activityToggle?.textContent).toContain('Reviewed the repository and validated the result');
    expect(activityToggle?.textContent).not.toContain('reasoning step');
    expect(activityToggle?.textContent).not.toContain('tools');
    await view.click(activityToggle!);
    expect(view.container.textContent).toContain('Read File');
    expect(view.container.textContent).toContain('Failed Read');
    expect(view.container.textContent).not.toContain('Tool Call');
    expect(view.container.textContent!.indexOf('BACKEND_REASONING')).toBeLessThan(view.container.textContent!.indexOf('Read File'));
    expect(view.container.textContent!.indexOf('Read File')).toBeLessThan(view.container.textContent!.indexOf('FINAL_RESPONSE'));

    await view.unmount();
    const streamingView = await renderWithProviders(renderMsg(true), { strictTrpc: false });
    expect(streamingView.container.textContent).toContain('BACKEND_REASONING');
    expect(streamingView.container.textContent).toContain('Read File');
    expect(streamingView.container.textContent!.indexOf('Read File')).toBeLessThan(streamingView.container.textContent!.indexOf('FINAL_RESPONSE'));
    expect(streamingView.container.textContent).not.toContain('Expand activity');
  });

  it('renders lone reasoning as its own collapsible block without an activity dropdown', async () => {
    const [{ AgentMsg }, { ConversationPresentationProvider }] = await Promise.all([
      import('@/client/lilka/components/molecules/AgentMsg'),
      import('@/client/lilka/contexts/ConversationPresentationContext'),
    ]);

    const view = await renderWithProviders(
      <ConversationPresentationProvider principal="lone-reasoning">
        <AgentMsg
          agentName="QA"
          agentColor="red"
          agentAvatar="Q"
          body="FINAL"
          parts={[
            { type: 'text', text: 'intro' },
            { type: 'reasoning', text: 'SOLO_THINKING' },
            { type: 'text', text: 'FINAL' },
          ]}
          executionKey="A:chat:lone"
        />
      </ConversationPresentationProvider>,
      { strictTrpc: false },
    );

    expect(activityToggles(view.container)).toHaveLength(0);
    expect([...view.container.querySelectorAll('button')].some((button) => button.textContent?.includes('Activity'))).toBe(false);
    expect(view.container.textContent).not.toContain('SOLO_THINKING');
    const reasoningToggle = view.container.querySelector<HTMLButtonElement>('[data-reasoning-part] > button');
    expect(reasoningToggle).not.toBeNull();
    await view.click(reasoningToggle!);
    expect(view.container.textContent).toContain('SOLO_THINKING');
  });

  it('toggles tool call disclosure open and closed', async () => {
    const [{ AgentMsg }, { ConversationPresentationProvider }] = await Promise.all([
      import('@/client/lilka/components/molecules/AgentMsg'),
      import('@/client/lilka/contexts/ConversationPresentationContext'),
    ]);

    const view = await renderWithProviders(
      <ConversationPresentationProvider principal="tool-toggle">
        <AgentMsg
          agentName="QA"
          agentColor="red"
          agentAvatar="Q"
          body=""
          parts={[
            { type: 'reasoning', text: 'think' },
            { type: 'tool-call', toolCall: { id: 't1', name: 'read_file', input: '{"path":"README.md"}', out: 'OK', status: 'done' } },
          ]}
          executionKey="A:chat:tool-toggle"
        />
      </ConversationPresentationProvider>,
      { strictTrpc: false },
    );

    const toolHeader = view.container.querySelector('[data-tool-call-id="t1"] > button') as HTMLElement;
    expect(toolHeader).not.toBeNull();
    expect(toolHeader.getAttribute('aria-expanded')).toBe('false');
    expect(toolHeader.textContent).toContain('README.md');
    expect(view.container.textContent).not.toContain('OK');
    await view.click(toolHeader);
    expect(toolHeader.getAttribute('aria-expanded')).toBe('true');
    expect(view.container.textContent).toContain('OK');
    await view.click(toolHeader);
    expect(toolHeader.getAttribute('aria-expanded')).toBe('false');
    expect(view.container.textContent).not.toContain('OK');
  });

  it('keeps separate activity dropdowns independent', async () => {
    const [{ AgentMsg }, { ConversationPresentationProvider }] = await Promise.all([
      import('@/client/lilka/components/molecules/AgentMsg'),
      import('@/client/lilka/contexts/ConversationPresentationContext'),
    ]);

    const view = await renderWithProviders(
      <ConversationPresentationProvider principal="dual-activity">
        <AgentMsg
          agentName="QA"
          agentColor="red"
          agentAvatar="Q"
          body="END"
          activitySummary="GLOBAL_ACTIVITY_SUMMARY"
          parts={[
            { type: 'tool-call', toolCall: { id: 't1', name: 'alpha_tool', input: '{}', out: 'A', status: 'done' } },
            { type: 'tool-call', toolCall: { id: 't2', name: 'beta_tool', input: '{}', out: 'B', status: 'done' } },
            { type: 'text', text: 'middle' },
            { type: 'tool-call', toolCall: { id: 't3', name: 'gamma_tool', input: '{}', out: 'C', status: 'done' } },
            { type: 'tool-call', toolCall: { id: 't4', name: 'delta_tool', input: '{}', out: 'D', status: 'done' } },
            { type: 'text', text: 'END' },
          ]}
          executionKey="A:chat:dual"
        />
      </ConversationPresentationProvider>,
      { strictTrpc: false },
    );

    const toggles = activityToggles(view.container);
    expect(toggles).toHaveLength(2);
    expect(view.container.textContent).not.toContain('GLOBAL_ACTIVITY_SUMMARY');
    expect(view.container.textContent).not.toContain('Alpha Tool');
    expect(view.container.textContent).not.toContain('Gamma Tool');

    await view.click(toggles[0]!);
    expect(view.container.textContent).toContain('Alpha Tool');
    expect(view.container.textContent).not.toContain('Gamma Tool');

    await view.click(toggles[1]!);
    expect(view.container.textContent).toContain('Alpha Tool');
    expect(view.container.textContent).toContain('Gamma Tool');

    await view.click(toggles[0]!);
    expect(view.container.textContent).not.toContain('Alpha Tool');
    expect(view.container.textContent).toContain('Gamma Tool');
  });

  it('renders mermaid fenced code blocks, Markdown list markers, and Action Surface continuous paragraphs', async () => {
    const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
    const view = await renderWithProviders(
      <AgentMsg
        agentName="QA"
        agentColor="red"
        agentAvatar="Q"
        body={'# Overview\n```mermaid\nflowchart TD\nA[ContextFocus] --> B[Compaction]\nB --> C[ChangesPanel]\n```'}
      />,
      { strictTrpc: false },
    );

    const block = view.container.querySelector<HTMLElement>('[data-streamdown="code-block"][data-language="mermaid"]');
    expect(block).not.toBeNull();
    expect(block?.textContent).toContain('flowchart TD');
    expect(block?.textContent).toContain('ContextFocus');
    expect(block?.querySelector('[data-streamdown="code-block-copy-button"]')).not.toBeNull();
    expect(block?.querySelector('[data-streamdown="code-block-download-button"]')).not.toBeNull();

    await view.rerender(<AgentMsg agentName="ACP" agentColor="red" agentAvatar="A" body={'- shell_ls\n- shell_print_work_directory\n\n3. first\n4. second'} />);
    const ul = view.container.querySelector('ul');
    const ol = view.container.querySelector('ol');
    expect(ul?.getAttribute('data-streamdown')).toBe('unordered-list');
    expect(ul?.classList.contains('list-disc')).toBe(true);
    expect(view.container.querySelectorAll('ul > li')).toHaveLength(2);
    expect(ol?.getAttribute('data-streamdown')).toBe('ordered-list');
    expect(ol?.classList.contains('list-decimal')).toBe(true);
    expect(ol?.getAttribute('start')).toBe('3');
    expect(view.container.querySelector('.lk-agent-response-copy')).not.toBeNull();
    expect(view.container.querySelector('article')?.classList.contains('lk-agent-response')).toBe(true);

    const telemetry = {
      type: 'activity' as const,
      activity: {
        id: 'surface-stream',
        kind: 'action-surface' as const,
        status: 'done' as const,
        payload: { phase: 'surface' as const, at: '2026-10-03T00:00:00Z', detail: {} },
      },
    };
    for (const isStreaming of [true, false]) {
      await view.rerender(
        <AgentMsg
          agentName="ACP"
          agentColor="red"
          agentAvatar="A"
          hideIdentity
          body="Olá! Tudo certo, sim."
          isStreaming={isStreaming}
          parts={[{ type: 'text', text: 'Olá! T' }, telemetry, { type: 'text', text: 'udo **certo**, sim.' }]}
        />,
      );
      const paragraphs = [...view.container.querySelectorAll('p')].filter((p) => p.textContent?.includes('Olá!'));
      expect(paragraphs).toHaveLength(1);
      expect(paragraphs[0]?.textContent).toBe('Olá! Tudo certo, sim.');
      expect(paragraphs[0]?.querySelector('strong, [data-streamdown="strong"]')?.textContent).toBe('certo');
      expect(view.container.querySelector('[aria-label="Action Surface surface"]')).not.toBeNull();
    }
  });

  it('copies answer Markdown without hidden reasoning or tool payloads and reports clipboard failures', async () => {
    const writeText = mock(async (_text: string) => {});
    Object.defineProperty(dom.getHandle().window.navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
    const markdown = '**Available tools**\n\n- shell_ls';

    const makeEl = (body = markdown) => (
      <AgentMsg
        agentName="ACP"
        agentColor="red"
        agentAvatar="A"
        hideIdentity
        body={body}
        parts={[
          { type: 'reasoning', text: 'PRIVATE_REASONING' },
          { type: 'tool-call', toolCall: { name: 'shell_ls', input: 'TOOL_INPUT', out: 'TOOL_OUTPUT', status: 'done' } },
          { type: 'text', text: body },
        ]}
      />
    );

    const view = await renderWithProviders(makeEl(), { strictTrpc: false });
    const copy = () => view.container.querySelector<HTMLButtonElement>('.lk-agent-response-copy')!;
    expect(copy()).not.toBeNull();
    await view.click(copy());
    expect(writeText).toHaveBeenCalledWith(markdown);
    expect(copy().getAttribute('aria-label')).toBe('Copied');

    await view.rerender(makeEl('Updated answer'));
    expect(copy().getAttribute('aria-label')).toBe('Copy response');

    writeText.mockImplementation(async () => {
      throw new Error('Clipboard denied');
    });
    await view.click(copy());
    expect(view.container.querySelector('[role="status"]')?.textContent).toContain('Could not copy the response.');
  });

  it('shows the real MCP name without redundant completion for persisted Kiro Running titles', async () => {
    const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
    const name = 'Running: @lilka-workspace/shell_print_work_directory';
    const view = await renderWithProviders(
      <AgentMsg
        agentName="ACP"
        agentColor="red"
        agentAvatar="A"
        parts={[{ type: 'tool-call', toolCall: { id: 'pwd', name, input: '{}', out: 'OK', status: 'done' } }]}
      />,
      { strictTrpc: false },
    );

    const caption = view.container.querySelector('[data-tool-call-id="pwd"] > button')?.textContent;
    expect(caption).toContain('@lilka-workspace/shell_print_work_directory');
    expect(caption).not.toContain('Running:');
    expect(caption).not.toMatch(/Completed|Concluído/);

    await view.rerender(
      <AgentMsg
        agentName="ACP"
        agentColor="red"
        agentAvatar="A"
        parts={[{ type: 'tool-call', toolCall: { id: 'pwd', name, input: '{}', out: '{"error":"Permission denied"}', status: 'error' } }]}
      />,
    );
    const failedCaption = view.container.querySelector('[data-tool-call-id="pwd"] > button')?.textContent;
    expect(failedCaption).toContain('@lilka-workspace/shell_print_work_directory');
    expect(failedCaption).toMatch(/fail|falhar/);
    expect(failedCaption).not.toMatch(/Completed|Concluído/);
  });

  it('shows tool summary duration and reported files while redacting failure secrets', async () => {
    const [{ ConversationPresentationProvider }, { AgentMsg }] = await Promise.all([
      import('@/client/lilka/contexts/ConversationPresentationContext'),
      import('@/client/lilka/components/molecules/AgentMsg/AgentMsg'),
    ]);

    const parts = [
      {
        type: 'tool-call' as const,
        toolCall: {
          id: 'ok',
          name: 'write_file',
          input: '{"path":"qa.txt"}',
          out: '{"files":[{"path":"qa.txt","change":"modified"}]}',
          status: 'done' as const,
          startedAt: '2026-09-05T00:00:00Z',
          completedAt: '2026-09-05T00:00:01.500Z',
        },
      },
      { type: 'tool-call' as const, toolCall: { id: 'error', name: 'failed_tool', input: '{}', out: '{"error":"password=short-secret"}' } },
      { type: 'text' as const, text: 'FINAL_RESPONSE' },
    ];

    const view = await renderWithProviders(
      <ConversationPresentationProvider principal="tool-summary">
        <AgentMsg agentName="QA" agentAvatar="Q" agentColor="blue" body="" hideIdentity executionKey="A:run" parts={parts} />
      </ConversationPresentationProvider>,
      { strictTrpc: false },
    );

    expect(view.container.textContent).not.toContain('short-secret');
    expect(view.container.textContent).not.toContain('qa.txt');
    const toggle = activityToggles(view.container)[0];
    expect(toggle).toBeDefined();
    await view.click(toggle!);
    expect(view.container.textContent).toContain('Failed Tool');

    const writeFileHeader = view.container.querySelector('[data-tool-call-id="ok"] > button') as HTMLElement;
    await view.click(writeFileHeader);
    expect(view.container.textContent).toContain('qa.txt');
    expect(view.container.textContent).toContain('modified');
    expect(view.container.querySelector('[data-tool-call-id="ok"]')).not.toBeNull();
    expect(view.container.querySelector('[data-tool-call-id="error"]')).not.toBeNull();
    expect(view.container.textContent).toContain('FINAL_RESPONSE');
  });

  it('bounds ToolPayloadInspector rendered output and redacts protected secrets', async () => {
    const { ToolPayloadInspector } = await import('@/client/lilka/components/molecules/AgentMsg/ToolPayloadInspector');
    const value = JSON.stringify({
      apiKey: 'sk-QA_SYNTHETIC_SECRET_1234567890',
      text: 'İ'.repeat(5000) + 'long output '.repeat(60000) + 'INSPECTOR_END_MARKER',
    });

    const view = await renderWithProviders(<ToolPayloadInspector label="Output" value={value} />);
    expect(view.container.querySelector('pre')!.textContent!.length).toBeLessThanOrEqual(8002);
    expect(view.container.textContent).not.toContain('INSPECTOR_END_MARKER');
    expect(view.container.textContent).not.toContain('sk-QA_SYNTHETIC_SECRET_1234567890');
    expect(view.container.querySelector('input')).toBeNull();
    expect(view.container.querySelector('button')).toBeNull();
  });

  it('ExecutionDeliverables keeps simple replies empty, shows partial evidence, and copies redacted execution', async () => {
    let copied = '';
    Object.defineProperty(dom.getHandle().window.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          copied = value;
        },
      },
    });
    const [{ ExecutionDeliverables }, { ToolPresentationSecretsContext }] = await Promise.all([
      import('@/client/lilka/components/molecules/AgentMsg/ExecutionDeliverables'),
      import('@/client/lilka/components/molecules/AgentMsg/ExecutionPresentation'),
    ]);

    const parts: any[] = [
      {
        type: 'tool-call',
        toolCall: {
          id: 'write-a',
          name: 'file_write',
          status: 'done',
          input: '{"path":"/project/alpha.txt","content":"new"}',
          out: 'Successfully wrote to /project/alpha.txt',
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'test-b',
          name: 'run_validation',
          status: 'error',
          input: '{"command":"bun test"}',
          out: '{"passed":false,"exitCode":1,"output":"password=QA_SECRET"}',
        },
      },
    ];

    const view = await renderWithProviders(<ExecutionDeliverables parts={[{ type: 'text', text: 'Olá' }]} status="completed" />);
    expect(view.container.textContent).toBe('');

    await view.rerender(<ExecutionDeliverables parts={parts} status="running" />);
    expect(view.container.textContent).toBe('');

    await view.rerender(
      <ToolPresentationSecretsContext.Provider value={['QA_SECRET']}>
        <ExecutionDeliverables parts={parts} status="completed" projectId="project-a" />
      </ToolPresentationSecretsContext.Provider>,
    );
    expect(view.container.textContent).toContain('Resultado parcial');
    expect(view.container.textContent).toContain('Validação não passou: bun test');
    expect(view.container.textContent).toContain('/project/alpha.txt');
    expect(view.container.textContent).not.toContain('QA_SECRET');

    const copyBtn = [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Copiar resultado')!;
    await view.click(copyBtn);
    expect(copied).toContain('Não passou: bun test');
    expect(copied).not.toContain('QA_SECRET');
    expect(copied).not.toContain('old.txt');

    await view.rerender(<ExecutionDeliverables parts={[parts[0]]} status="cancelled" />);
    expect(view.container.textContent).toContain('Resultado parcial');
    expect(view.container.textContent).toContain('Validação não registrada');
  });
});

describe('AgentMsg cognitive stream activity and reload hydration', () => {
  useClientDom();

  it('shows streamed cognitive activity without a project trace and preserves it after reload without polluting the response (CRU-26)', async () => {
    const [{ AgentMsg }, { ConversationPresentationProvider }, { resolveAgentMsgParts }] = await Promise.all([
      import('@/client/lilka/components/molecules/AgentMsg'),
      import('@/client/lilka/contexts/ConversationPresentationContext'),
      import('@/client/lilka/features/chat/components/MessagesList/MessagesList'),
    ]);

    const state = createStreamUiState();
    const raw = [cognitiveSelected, cognitiveFallback, cognitiveFallback, { type: 'text-delta', text: 'FINAL ANSWER' }];
    for (const event of raw) reduceStreamEventState(state, event);
    expect(state.text).toBe('FINAL ANSWER');
    expect(state.parts.filter((part) => part.type === 'activity')).toHaveLength(2);

    const makeEl = (parts: typeof state.parts) => (
      <ConversationPresentationProvider principal="cognitive-no-project">
        <AgentMsg
          agentName="Agent"
          agentColor="blue"
          agentAvatar="A"
          body={state.text}
          parts={parts}
          executionKey="personal:cognitive"
          executionStatus="completed"
        />
      </ConversationPresentationProvider>
    );

    const view = await renderWithProviders(makeEl(state.parts), { strictTrpc: false });
    expect(view.container.textContent).toContain('FINAL ANSWER');
    const toggle = activityToggles(view.container)[0];
    expect(toggle).toBeDefined();
    expect(toggle?.textContent).toBe('Activity');
    await view.click(toggle!);
    expect(view.container.textContent).toContain('Memory selection');
    expect(view.container.textContent).toContain('2 validated selections');
    expect(view.container.textContent).toContain('Local selector → Local writer');
    expect(view.container.textContent).toContain('Engine timed out');
    expect(view.container.textContent).toContain('Explicit policy');
    expect(view.container.querySelectorAll('summary')).toHaveLength(2);

    const hydrated = resolveAgentMsgParts({ id: 'message', role: 'assistant', content: 'FINAL ANSWER', streamParts: raw, createdAt: new Date() } as never);
    expect(hydrated).toEqual(state.parts.map(({ agentName: _agent, stepName: _step, ...part }) => part));

    await view.unmount();
    const reloaded = await renderWithProviders(makeEl(hydrated as typeof state.parts), { strictTrpc: false });
    expect(reloaded.container.textContent).toContain('Local selector → Local writer');
    expect(reloaded.container.textContent).toContain('FINAL ANSWER');
    expect(reloaded.container.querySelectorAll('summary')).toHaveLength(2);
  });

  it('rejects malformed cognitive chunks and drops unknown private fields before rendering (CRU-26)', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { ...cognitiveSelected, payload: { ...cognitiveSelected.payload, apiKey: 'private-key', privateContext: 'private-memory' } });
    reduceStreamEventState(state, { ...cognitiveFallback, eventId: '' });
    reduceStreamEventState(state, { ...cognitiveFallback, payload: { ...cognitiveFallback.payload, source: 'magic' } });
    expect(state.parts).toHaveLength(1);
    expect(JSON.stringify(state.parts)).not.toContain('private-key');
    expect(JSON.stringify(state.parts)).not.toContain('private-memory');
    expect(state.text).toBe('');
  });

  it('deduplicates persisted cognitive activity against the same journal event while retaining it without a trace (CRU-26)', async () => {
    const { expandMessageStreamToTimelineItems, expandResponsePartBatches } = await import(
      '@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskActivityTimeline'
    );
    const message = { id: 'message', role: 'assistant', content: '', streamParts: [cognitiveSelected], createdAt: new Date() };
    expect(expandMessageStreamToTimelineItems(message, [], 0).items).toHaveLength(1);
    const journal = {
      id: 'journal',
      sequence: 1,
      type: 'cognitive.operation',
      occurredAt: new Date(),
      payload: { ...cognitiveSelected.payload, eventId: cognitiveSelected.eventId },
    };
    expect(expandMessageStreamToTimelineItems(message, [journal], 0).items).toHaveLength(0);
    const batch = {
      id: 'batch',
      modelCallId: 'call',
      partIndexStart: 0,
      partIndexEnd: 0,
      bodyState: 'available' as const,
      parts: [{ partIndex: 0, type: cognitiveSelected.type, occurredAt: new Date(), payload: cognitiveSelected }],
    };
    expect(expandResponsePartBatches([batch], []).items).toHaveLength(1);
    expect(expandResponsePartBatches([batch], [journal]).items).toHaveLength(0);
  });

  it('rehydrates the authoritative authored tool input instead of restoring a longer draft or partial buffer (CRU-15/26)', async () => {
    const { resolveAgentMsgParts } = await import('@/client/lilka/features/chat/components/MessagesList/MessagesList');
    const draft = { content: 'This is a longer draft that must never win over the configured memory writer.' };
    const authored = { content: 'Verified preference' };
    const parts = resolveAgentMsgParts({
      id: 'message',
      role: 'assistant',
      content: '',
      createdAt: new Date(),
      streamParts: [
        { type: 'tool-input-delta', toolCallId: 'write', inputTextDelta: JSON.stringify(draft) },
        { type: 'tool-call', toolCallId: 'write', toolName: 'memory_create', input: draft },
        { type: 'tool-call', toolCallId: 'write', toolName: 'memory_create', input: authored, inputReplaced: true },
        { type: 'tool-result', toolCallId: 'write', toolName: 'memory_create', output: { success: true } },
      ],
    } as never);
    expect(parts).toHaveLength(1);
    expect(parts?.[0]).toMatchObject({ type: 'tool-call', toolCall: { status: 'done' } });
    const first = parts?.[0];
    expect(first?.type === 'tool-call' ? JSON.parse(first.toolCall.input) : null).toEqual(authored);
  });
});
