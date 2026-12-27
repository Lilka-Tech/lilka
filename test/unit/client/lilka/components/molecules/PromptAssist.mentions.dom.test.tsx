import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import type { Root } from 'react-dom/client';

const initialBrowser = new Window();
Object.assign(globalThis, {
  window: initialBrowser,
  document: initialBrowser.document,
  navigator: initialBrowser.navigator,
  HTMLElement: initialBrowser.HTMLElement,
  KeyboardEvent: initialBrowser.KeyboardEvent,
});
const { createRoot } = await import('react-dom/client');

mock.module('@/client/lilka/service', () => ({
  trpc: {
    commandRouter: {
      queryCommands: {
        useQuery: () => ({ data: [], isLoading: false, isError: false }),
      },
    },
    messageRouter: {
      queryExecutionTargets: {
        useQuery: () => ({
          data: [
            {
              ref: { kind: 'agent', agentId: 'a-1' },
              kind: 'agent',
              mentionToken: '@agent:backend-engineer',
              harnessLabel: 'Backend Engineer',
              modelLabel: 'gpt-5',
              displayLabel: 'Backend Engineer · gpt-5',
            },
            {
              ref: { kind: 'agent', agentId: 'a-2' },
              kind: 'agent',
              mentionToken: '@agent:opencode',
              harnessLabel: 'OpenCode',
              modelLabel: 'Free - Auto',
              displayLabel: 'OpenCode · Free - Auto',
            },
            {
              ref: {
                kind: 'agent',
                agentId: 'a-1',
                modelSlug: 'claude-sonnet-4',
              },
              kind: 'harness-model',
              mentionToken: '@agent:backend-engineer:claude-sonnet-4',
              harnessLabel: 'Backend Engineer',
              modelLabel: 'claude-sonnet-4',
              displayLabel: 'Backend Engineer:claude-sonnet-4',
            },
          ],
        }),
      },
    },
    lineRouter: {
      queryLinesByProject: {
        useQuery: () => ({
          data: [
            {
              id: 'line-11111111',
              name: 'Feature Delivery',
              description: 'Main line',
            },
          ],
        }),
      },
      queryLines: { useQuery: () => ({ data: [] }) },
    },
    conversationRouter: {
      queryConversations: {
        useQuery: () => ({
          data: [
            {
              id: 'chat-22222222',
              title: 'Auth refactor',
              targetName: 'Backend Engineer',
            },
          ],
        }),
      },
    },
    taskRouter: {
      queryTasks: {
        useQuery: () => ({
          data: [
            {
              id: 'task-33333333',
              input: 'Fix OAuth refresh',
              status: 'running',
            },
          ],
        }),
      },
    },
  },
}));

const { PromptAssistPanel, usePromptAssist } =
  require('@/client/lilka/components/molecules/PromptAssist/PromptAssist') as typeof import('@/client/lilka/components/molecules/PromptAssist/PromptAssist');

function Harness({ initialValue }: { initialValue: string }) {
  const [value, setValue] = useState(initialValue);
  const assist = usePromptAssist({
    value,
    projectId: '00000000-0000-0000-0000-000000000001',
    fileCandidates: [
      { name: 'README.md', path: 'README.md' },
      { name: 'app.ts', path: 'src/app.ts' },
      { name: 'auth.ts', path: 'src/auth.ts' },
    ],
  });
  const [activeIndex, setActiveIndex] = useState(0);
  return (
    <div>
      <textarea
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={(e) => {
          if (assist.isOpen && e.key === 'Tab') {
            e.preventDefault();
            const selected = assist.options[Math.min(activeIndex, assist.options.length - 1)];
            if (selected) {
              setValue(assist.apply(selected));
              setActiveIndex(0);
            }
          }
        }}
      />
      <PromptAssistPanel
        options={assist.options}
        activeIndex={activeIndex}
        onSelect={(option) => {
          setValue(assist.apply(option));
          setActiveIndex(0);
        }}
      />
    </div>
  );
}

describe('PromptAssist @ mentions for files, agents, lines, chats, and tasks', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      navigator: browser.navigator,
      Node: browser.Node,
      HTMLElement: browser.HTMLElement,
      HTMLButtonElement: browser.HTMLButtonElement,
      Event: browser.Event,
      MouseEvent: browser.MouseEvent,
      KeyboardEvent: browser.KeyboardEvent,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('shows @file/@agent/@line/@chat/@task alongside workspace files on bare @', async () => {
    await act(async () => root.render(<Harness initialValue="@" />));
    expect(container.textContent).toContain('@file');
    expect(container.textContent).toContain('@agent');
    expect(container.textContent).toContain('@line');
    expect(container.textContent).toContain('@chat');
    expect(container.textContent).toContain('@task');
    expect(container.textContent).toContain('README.md');
    expect(container.textContent).toContain('app.ts');
  });

  it('autocompletes @a + Tab -> @agent: and lists all agents even when files contain "a"', async () => {
    await act(async () => root.render(<Harness initialValue="@a" />));
    const textarea = container.querySelector('textarea')!;
    await act(async () => {
      textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    expect(textarea.value).toBe('@agent:');
    expect(container.textContent).toContain('Backend Engineer · gpt-5');
    expect(container.textContent).toContain('OpenCode · Free - Auto');
  });

  it('autocompletes @f/@l/@c/@t + Tab -> @file:/@line:/@chat:/@task: and lists matching items', async () => {
    await act(async () => root.render(<Harness initialValue="@f" />));
    let textarea = container.querySelector('textarea')!;
    await act(async () => {
      textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    expect(textarea.value).toBe('@file:');
    expect(container.textContent).toContain('README.md');
    expect(container.textContent).toContain('app.ts');
    // Second Tab selects the first file using @file: prefix
    await act(async () => {
      textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    expect(textarea.value).toBe('@file:README.md ');

    await act(async () => root.render(<Harness key="line" initialValue="@l" />));
    textarea = container.querySelector('textarea')!;
    await act(async () => {
      textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    expect(textarea.value).toBe('@line:');
    expect(container.textContent).toContain('Feature Delivery');

    await act(async () => root.render(<Harness key="chat" initialValue="@c" />));
    textarea = container.querySelector('textarea')!;
    await act(async () => {
      textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    expect(textarea.value).toBe('@chat:');
    expect(container.textContent).toContain('Auth refactor');

    await act(async () => root.render(<Harness key="task" initialValue="@t" />));
    textarea = container.querySelector('textarea')!;
    await act(async () => {
      textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    expect(textarea.value).toBe('@task:');
    expect(container.textContent).toContain('Fix OAuth refresh');
  });

  it('lists fallback models under @agent:<slug>:', async () => {
    await act(async () => root.render(<Harness initialValue="@agent:backend-engineer:" />));
    expect(container.textContent).toContain('Backend Engineer:claude-sonnet-4');
  });
});
