import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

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

function Harness({ value }: { value: string }) {
  const assist = usePromptAssist({
    value,
    projectId: '00000000-0000-0000-0000-000000000001',
    fileCandidates: [
      { name: 'README.md', path: 'README.md' },
      { name: 'app.ts', path: 'src/app.ts' },
    ],
  });
  const [activeIndex] = useState(0);
  return <PromptAssistPanel options={assist.options} activeIndex={activeIndex} onSelect={() => undefined} />;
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

  it('preserves workspace files alongside @agent/@line/@chat/@task categories on bare @', async () => {
    await act(async () => root.render(<Harness value="@" />));
    expect(container.textContent).toContain('@agent');
    expect(container.textContent).toContain('@line');
    expect(container.textContent).toContain('@chat');
    expect(container.textContent).toContain('@task');
    expect(container.textContent).toContain('README.md');
    expect(container.textContent).toContain('app.ts');
  });

  it('lists all agents with their active model under @agent: and fallback models under @agent:<slug>:', async () => {
    await act(async () => root.render(<Harness value="@agent:" />));
    expect(container.textContent).toContain('Backend Engineer · gpt-5');
    expect(container.textContent).toContain('OpenCode · Free - Auto');

    await act(async () => root.render(<Harness value="@agent:backend-engineer:" />));
    expect(container.textContent).toContain('Backend Engineer:claude-sonnet-4');
  });

  it('lists lines, conversations, and tasks under @line:, @chat:, and @task:', async () => {
    await act(async () => root.render(<Harness value="@line:" />));
    expect(container.textContent).toContain('Feature Delivery');

    await act(async () => root.render(<Harness value="@chat:" />));
    expect(container.textContent).toContain('Auth refactor');

    await act(async () => root.render(<Harness value="@task:" />));
    expect(container.textContent).toContain('Fix OAuth refresh');
  });
});
