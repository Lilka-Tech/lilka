import { describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

mock.restore();
mock.module('@/client/lilka/components/molecules/StreamingIndicator', () => ({ StreamingIndicator: () => null }));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    systemBehaviorRouter: {
      querySystemBehaviors: { useQuery: () => ({ data: [] }) },
    },
  },
}));

function activityToggles(container: ParentNode) {
  return [...container.querySelectorAll('button')].filter((button) => button.getAttribute('aria-label')?.toLowerCase().includes('activity details'));
}

function setupDom() {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return window;
}

describe('execution presentation', () => {
  it('groups reasoning and successful tools in one activity dropdown while keeping text and attention visible', async () => {
    const window = setupDom();
    const { createRoot } = await import('react-dom/client');
    const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
    const { ConversationPresentationProvider } = await import('@/client/lilka/contexts/ConversationPresentationContext');
    const parts: any[] = [
      { type: 'reasoning', text: 'BACKEND_REASONING' },
      { type: 'tool-call', toolCall: { id: 'tool-a', name: 'read_file', input: '{}', out: 'OK', status: 'done' } },
      { type: 'tool-call', toolCall: { id: 'tool-b', name: 'failed_read', input: '{}', out: '{"error":"File missing"}', status: 'error' } },
      { type: 'text', text: 'FINAL_RESPONSE' },
    ];
    const container = document.createElement('div');
    document.body.append(container);
    let root = createRoot(container);
    const render = (streaming = false) =>
      act(async () =>
        root.render(
          <ConversationPresentationProvider principal="summary-test">
            <AgentMsg
              agentName="QA"
              agentColor="red"
              agentAvatar="Q"
              body="FINAL_RESPONSE"
              parts={parts}
              activitySummary="Reviewed the repository and validated the result"
              duration="8.0s"
              executionKey="A:chat:run"
              executionStatus={streaming ? 'running' : 'completed'}
              isStreaming={streaming}
            />
          </ConversationPresentationProvider>,
        ),
      );

    try {
      await render();
      expect(container.querySelector('[aria-label="Execution controls"]')).toBeNull();
      expect(container.textContent).not.toContain('Expand all');
      expect(container.textContent).toContain('FINAL_RESPONSE');
      expect(container.textContent).not.toContain('BACKEND_REASONING');
      expect(container.textContent).not.toContain('Failed Read');
      expect(activityToggles(container)).toHaveLength(1);

      const activityToggle = activityToggles(container)[0];
      expect(activityToggle).not.toBeUndefined();
      expect(activityToggle?.textContent).toContain('Reviewed the repository and validated the result');
      expect(activityToggle?.textContent).not.toContain('reasoning step');
      expect(activityToggle?.textContent).not.toContain('tools');
      await act(async () => activityToggle?.click());
      expect(container.textContent).toContain('BACKEND_REASONING');
      const reasoningPart = container.querySelector('[data-reasoning-part]') as HTMLElement | null;
      expect(reasoningPart?.textContent).toBe('BACKEND_REASONING');
      expect((reasoningPart?.firstElementChild as HTMLElement | null)?.style.fontStyle).toBe('normal');
      expect(container.textContent).toContain('Read File');
      expect(container.textContent).toContain('Failed Read');
      expect(container.textContent).not.toContain('Tool Call');
      expect(container.textContent!.indexOf('BACKEND_REASONING')).toBeLessThan(container.textContent!.indexOf('Read File'));
      expect(container.textContent!.indexOf('read_file')).toBeLessThan(container.textContent!.indexOf('FINAL_RESPONSE'));

      await act(async () => root.unmount());
      root = createRoot(container);
      await render(true);
      expect(container.textContent).toContain('BACKEND_REASONING');
      expect(container.textContent!.indexOf('Activity')).toBeLessThan(container.textContent!.indexOf('FINAL_RESPONSE'));
      expect(container.textContent).not.toContain('Expand activity');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.happyDOM.abort();
    }
  });

  it('renders lone reasoning inline without an activity dropdown', async () => {
    const window = setupDom();
    const { createRoot } = await import('react-dom/client');
    const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
    const { ConversationPresentationProvider } = await import('@/client/lilka/contexts/ConversationPresentationContext');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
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
        ),
      );
      expect([...container.querySelectorAll('button')].some((button) => button.textContent?.includes('Activity'))).toBe(false);
      expect(container.textContent).toContain('SOLO_THINKING');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.happyDOM.abort();
    }
  });

  it('toggles tool call disclosure open and closed', async () => {
    const window = setupDom();
    const { createRoot } = await import('react-dom/client');
    const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
    const { ConversationPresentationProvider } = await import('@/client/lilka/contexts/ConversationPresentationContext');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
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
        ),
      );
      const activityToggle = activityToggles(container)[0];
      await act(async () => activityToggle!.click());
      const toolHeader = container.querySelector('[data-tool-call-id="t1"] > button') as HTMLElement;
      expect(toolHeader.getAttribute('aria-expanded')).toBe('false');
      expect(toolHeader.textContent).toContain('README.md');
      expect(container.textContent).not.toContain('OK');
      await act(async () => toolHeader.click());
      expect(toolHeader.getAttribute('aria-expanded')).toBe('true');
      expect(container.textContent).toContain('OK');
      await act(async () => toolHeader.click());
      expect(toolHeader.getAttribute('aria-expanded')).toBe('false');
      expect(container.textContent).not.toContain('OK');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.happyDOM.abort();
    }
  });

  it('keeps separate activity dropdowns independent', async () => {
    const window = setupDom();
    const { createRoot } = await import('react-dom/client');
    const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
    const { ConversationPresentationProvider } = await import('@/client/lilka/contexts/ConversationPresentationContext');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <ConversationPresentationProvider principal="dual-activity">
            <AgentMsg
              agentName="QA"
              agentColor="red"
              agentAvatar="Q"
              body="END"
              activitySummary="GLOBAL_ACTIVITY_SUMMARY"
              parts={[
                { type: 'reasoning', text: 'FIRST_BLOCK' },
                { type: 'tool-call', toolCall: { id: 't1', name: 'alpha', input: '{}', out: 'A', status: 'done' } },
                { type: 'text', text: 'middle' },
                { type: 'reasoning', text: 'SECOND_BLOCK' },
                { type: 'tool-call', toolCall: { id: 't2', name: 'beta', input: '{}', out: 'B', status: 'done' } },
                { type: 'text', text: 'END' },
              ]}
              executionKey="A:chat:dual"
            />
          </ConversationPresentationProvider>,
        ),
      );
      const toggles = activityToggles(container);
      expect(toggles).toHaveLength(2);
      expect(toggles[0]!.textContent).toBeTruthy();
      expect(toggles[1]!.textContent).toBeTruthy();
      expect(container.textContent).not.toContain('GLOBAL_ACTIVITY_SUMMARY');
      expect(container.textContent).not.toContain('FIRST_BLOCK');
      expect(container.textContent).not.toContain('SECOND_BLOCK');
      await act(async () => toggles[0]!.click());
      expect(container.textContent).toContain('FIRST_BLOCK');
      expect(container.textContent).not.toContain('SECOND_BLOCK');
      await act(async () => toggles[1]!.click());
      expect(container.textContent).toContain('FIRST_BLOCK');
      expect(container.textContent).toContain('SECOND_BLOCK');
      await act(async () => toggles[0]!.click());
      expect(container.textContent).not.toContain('FIRST_BLOCK');
      expect(container.textContent).toContain('SECOND_BLOCK');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.happyDOM.abort();
    }
  });

  it('renders flow diagrams as a compact part of the response instead of a full-width panel', async () => {
    const window = setupDom();
    const { createRoot } = await import('react-dom/client');
    const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <AgentMsg
            agentName="QA"
            agentColor="red"
            agentAvatar="Q"
            body={'# Overview\n```mermaid\nflowchart TD\nA[ContextFocus] --> B[Compaction]\nB --> C[ChangesPanel]\n```'}
          />,
        ),
      );
      const diagram = container.querySelector('[data-flow-diagram]') as HTMLElement | null;
      const node = container.querySelector('[data-flow-node]') as HTMLElement | null;
      const diagramCode = diagram?.closest('code') as HTMLElement | null;
      expect(diagramCode?.style.border).toBe('0px');
      expect(diagramCode?.style.background).toBe('transparent');
      expect(node?.style.maxWidth).toBe('440px');
      expect(node?.style.boxShadow).toBe('');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.happyDOM.abort();
    }
  });
});

it('renders streamed text interrupted by Action Surface telemetry as one Markdown paragraph', async () => {
  const window = setupDom();
  const { createRoot } = await import('react-dom/client');
  const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const telemetry = {
    type: 'activity' as const,
    activity: {
      id: 'surface-stream',
      kind: 'action-surface' as const,
      status: 'done' as const,
      payload: { phase: 'surface' as const, at: '2026-10-03T00:00:00Z', detail: {} },
    },
  };
  try {
    for (const isStreaming of [true, false]) {
      await act(async () =>
        root.render(
          <AgentMsg
            agentName="ACP"
            agentColor="red"
            agentAvatar="A"
            hideIdentity
            body="Olá! Tudo certo, sim."
            isStreaming={isStreaming}
            parts={[{ type: 'text', text: 'Olá! T' }, telemetry, { type: 'text', text: 'udo **certo**, sim.' }]}
          />,
        ),
      );
      const paragraphs = [...container.querySelectorAll('p')].filter((paragraph) => paragraph.textContent?.includes('Olá!'));
      expect(paragraphs).toHaveLength(1);
      expect(paragraphs[0]?.textContent).toBe('Olá! Tudo certo, sim.');
      expect(paragraphs[0]?.querySelector('strong')?.textContent).toBe('certo');
      expect(container.querySelector('[aria-label="Action Surface surface"]')).not.toBeNull();
    }
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

it('copies the answer Markdown without hidden reasoning or tool payloads and reports clipboard failures', async () => {
  const window = setupDom();
  const writeText = mock(async (_text: string) => {});
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText } });
  const { createRoot } = await import('react-dom/client');
  const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const markdown = '**Available tools**\n\n- shell_ls';
  const render = (body = markdown) =>
    act(async () =>
      root.render(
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
        />,
      ),
    );
  try {
    await render();
    const copy = () => container.querySelector<HTMLButtonElement>('.lk-agent-response-copy')!;
    expect(copy()).not.toBeNull();
    await act(async () => copy().click());
    expect(writeText).toHaveBeenCalledWith(markdown);
    expect(copy().getAttribute('aria-label')).toBe('Copied');
    await render('Updated answer');
    expect(copy().getAttribute('aria-label')).toBe('Copy response');
    writeText.mockImplementation(async () => {
      throw new Error('Clipboard denied');
    });
    await act(async () => copy().click());
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Could not copy the response.');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

it('renders Markdown list markers and preserves ordered list numbering', async () => {
  const window = setupDom();
  const { createRoot } = await import('react-dom/client');
  const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(<AgentMsg agentName="ACP" agentColor="red" agentAvatar="A" body={'- shell_ls\n- shell_print_work_directory\n\n3. first\n4. second'} />),
    );
    expect(container.querySelector('ul')?.style.listStyleType).toBe('disc');
    expect(container.querySelectorAll('ul > li')).toHaveLength(2);
    expect(container.querySelector('ol')?.style.listStyleType).toBe('decimal');
    expect(container.querySelector('ol')?.getAttribute('start')).toBe('3');
    expect(container.querySelector('.lk-agent-response-copy')).not.toBeNull();
    expect(container.querySelector('article')?.classList.contains('lk-agent-response')).toBe(true);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

it('shows the real MCP name without redundant completion for persisted Kiro Running titles', async () => {
  const window = setupDom();
  const { createRoot } = await import('react-dom/client');
  const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    const name = 'Running: @lilka-workspace/shell_print_work_directory';
    await act(async () =>
      root.render(
        <AgentMsg
          agentName="ACP"
          agentColor="red"
          agentAvatar="A"
          parts={[{ type: 'tool-call', toolCall: { id: 'pwd', name, input: '{}', out: 'OK', status: 'done' } }]}
        />,
      ),
    );
    const caption = container.querySelector('[data-tool-call-id="pwd"] > button')?.textContent;
    expect(caption).toContain('@lilka-workspace/shell_print_work_directory');
    expect(caption).not.toContain('Running:');
    expect(caption).not.toMatch(/Completed|Concluído/);
    await act(async () =>
      root.render(
        <AgentMsg
          agentName="ACP"
          agentColor="red"
          agentAvatar="A"
          parts={[{ type: 'tool-call', toolCall: { id: 'pwd', name, input: '{}', out: '{"error":"Permission denied"}', status: 'error' } }]}
        />,
      ),
    );
    const failedCaption = container.querySelector('[data-tool-call-id="pwd"] > button')?.textContent;
    expect(failedCaption).toContain('@lilka-workspace/shell_print_work_directory');
    expect(failedCaption).toMatch(/fail|falhar/);
    expect(failedCaption).not.toMatch(/Completed|Concluído/);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
