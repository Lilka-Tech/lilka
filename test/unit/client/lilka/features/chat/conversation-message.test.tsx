import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  HTMLElement: browser.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
const { MessagesList } = await import('@/client/lilka/features/chat/components/MessagesList/MessagesList');

import { parseConversationMessage, sentConversationMessage, sentConversationMessages } from '@/client/lilka/utils/conversation-message';

const correspondence = {
  sourceConversationId: 'source-id',
  sourceConversationTitle: 'Research chat',
  targetConversationId: 'target-id',
  targetConversationTitle: 'Implementation chat',
  message: 'Check this contract.\nKeep compatibility.',
};

it('shows incoming chat attribution as visible text and keeps legacy messages readable', () => {
  const conversation = {
    id: 'target-id',
    kind: 'agent',
    messages: [
      {
        id: 'incoming',
        role: 'user',
        content: correspondence.message,
        createdAt: new Date(),
        providerMetadata: { conversationMessage: correspondence },
      },
      {
        id: 'legacy',
        role: 'user',
        content: 'Legacy message',
        createdAt: new Date(),
      },
    ],
  } as Parameters<typeof MessagesList>[0]['conversation'];
  const html = renderToStaticMarkup(<MessagesList conversation={conversation} streaming={null} />);
  expect(html).toContain('Message sent by ');
  expect(html).toContain('>Research chat</a>');
  expect(html).toContain('href="?conversation=source-id"');
  expect(html).toContain('Legacy message');
  expect(html.match(/Message sent by/g)).toHaveLength(1);
});

it('shows successful outgoing messages without expanding activity for both messaging tools', () => {
  for (const name of ['send_message_to_conversation', 'message_subagent']) {
    const html = renderToStaticMarkup(
      <AgentMsg
        agentName="Agent"
        agentColor="red"
        agentAvatar="A"
        body=""
        tools={[
          {
            id: 'send',
            name,
            input: '{}',
            out: JSON.stringify({ conversationMessage: correspondence }),
            status: 'done',
          },
        ]}
      />,
    );
    expect(html).toContain('Message sent to ');
    expect(html).toContain('>Implementation chat</a>');
    expect(html).toContain('href="?conversation=target-id"');
    expect(html).toContain(correspondence.message);
    expect(html).not.toContain('data-activity-dropdown-content');
  }
});

it('handles missing, malformed and nested metadata without inventing attribution', () => {
  expect(parseConversationMessage({ message: 'Incomplete' })).toBeNull();
  expect(sentConversationMessage({ name: 'message_subagent', out: '{' })).toBeNull();
  expect(
    sentConversationMessage({
      name: 'unrelated',
      out: JSON.stringify({ conversationMessage: correspondence }),
    }),
  ).toBeNull();
  expect(
    sentConversationMessage({
      name: 'send_message_to_conversation',
      out: JSON.stringify({ extra: { conversationMessage: correspondence } }),
    }),
  ).toEqual(correspondence);
});

it('preserves attribution on DOM reload and never marks pending or failed tools as sent', async () => {
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  let root = createRoot(container);
  const render = async (status: 'running' | 'error' | 'done') => {
    const tools = JSON.parse(
      JSON.stringify([
        {
          id: 'send',
          name: 'message_subagent',
          status,
          input: '{}',
          out: JSON.stringify({ conversationMessage: correspondence }),
        },
      ]),
    );
    await act(async () => root.render(<AgentMsg agentName="Agent" agentColor="red" agentAvatar="A" body="" tools={tools} />));
  };
  try {
    await render('running');
    expect(container.textContent).not.toContain('Message sent to');
    await render('error');
    expect(container.textContent).not.toContain('Message sent to');
    await render('done');
    expect(container.textContent).toContain('Message sent to Implementation chat');
    await act(async () => root.unmount());
    root = createRoot(container);
    await render('done');
    expect(container.textContent).toContain(correspondence.message);
    expect(container.textContent).toContain('Message sent to Implementation chat');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('renders incoming attribution in the DOM after serialized conversation reload', async () => {
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  const conversation = JSON.parse(
    JSON.stringify({
      id: 'target-id',
      kind: 'agent',
      messages: [
        {
          id: 'incoming',
          role: 'user',
          content: correspondence.message,
          createdAt: new Date(),
          providerMetadata: {
            conversationMessage: {
              ...correspondence,
              sourceConversationTitle: '',
            },
          },
        },
      ],
    }),
  );
  try {
    await act(async () => root.render(<MessagesList conversation={conversation} streaming={null} />));
    expect(container.textContent).toContain('Message sent by source-id');
    expect(container.textContent).toContain(correspondence.message);
  } finally {
    await act(async () => root.unmount());
  }
});

it('recognizes Cursor/Kiro workspace names and MCP text envelopes', () => {
  for (const name of ['@lilka-workspace/send_message_to_conversation', '@lilka-workspace/message_subagent']) {
    const payload = { content: [{ type: 'text', text: JSON.stringify({ conversationMessage: correspondence }) }] };
    expect(sentConversationMessage({ name, status: 'done', out: JSON.stringify(payload) })).toEqual(correspondence);
    expect(sentConversationMessage({ name, out: JSON.stringify({ ...payload, isError: true }) })).toBeNull();
    expect(sentConversationMessage({ name, out: JSON.stringify({ conversationMessage: correspondence, success: false }) })).toBeNull();
  }
});

it('links names to the selected project chat without reloading the page', async () => {
  const { MemoryRouter, useLocation } = await import('react-router-dom');
  const { ConversationMessageLabel } = await import('@/client/lilka/components/molecules/ConversationMessageLabel');
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  function Location() {
    const location = useLocation();
    return (
      <output>
        {location.pathname}
        {location.search}
      </output>
    );
  }
  try {
    for (const direction of ['incoming', 'outgoing'] as const) {
      await act(async () =>
        root.render(
          <MemoryRouter key={direction} initialEntries={['/projects/project-1/work?conversation=current']}>
            <ConversationMessageLabel direction={direction} conversationId="side-chat" title="Side chat" projectId="project-1" />
            <Location />
          </MemoryRouter>,
        ),
      );
      const link = container.querySelector('a')!;
      expect(link.textContent).toBe('Side chat');
      expect(link.getAttribute('href')).toBe('/projects/project-1/work?conversation=side-chat');
      await act(async () => link.dispatchEvent(new browser.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }) as unknown as MouseEvent));
      expect(container.querySelector('output')?.textContent).toBe('/projects/project-1/work?conversation=side-chat');
    }
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('renders the actual Kiro execute_tool Json/MCP envelope and Cursor execute_tool envelope in the DOM', async () => {
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  const result = { success: true, entity: 'conversation', action: 'message_sent', conversationMessage: correspondence };
  const fixtures = [
    {
      name: '@lilka-workspace/execute_tool',
      input: JSON.stringify({
        name: 'send_message_to_conversation',
        args: { conversationId: 'target-id', message: correspondence.message },
        __tool_use_purpose: 'Ask review',
      }),
      out: JSON.stringify({ items: [{ Json: { content: [{ type: 'text', text: JSON.stringify(result) }] } }] }),
    },
    {
      name: 'lilka-workspace: execute_tool',
      input: JSON.stringify({
        providerIdentifier: 'lilka-workspace',
        toolName: 'execute_tool',
        args: { name: 'message_subagent', args: { conversationId: 'target-id', message: correspondence.message } },
      }),
      out: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(result) }] }),
    },
  ];
  try {
    for (const tool of fixtures) {
      await act(async () =>
        root.render(<AgentMsg agentName="Agent" agentColor="red" agentAvatar="A" body="" tools={[{ ...tool, id: 'actual-provider-call', status: 'done' }]} />),
      );
      expect(container.textContent).toContain('Message sent to Implementation chat');
      expect(container.textContent).toContain(correspondence.message);
      expect(container.querySelector('a')?.getAttribute('href')).toBe('?conversation=target-id');
      expect(container.querySelector('[data-activity-dropdown-content]')).toBeNull();
    }
    const cursorWithoutMetadata = { ...fixtures[1], out: JSON.stringify({ success: true }) };
    await act(async () =>
      root.render(
        <AgentMsg
          agentName="Agent"
          agentColor="red"
          agentAvatar="A"
          body=""
          tools={[{ ...cursorWithoutMetadata, id: 'cursor-no-metadata', status: 'done' }]}
        />,
      ),
    );
    expect(container.textContent).not.toContain('Message sent to');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('does not infer a send from unrelated execute_tool inputs, missing metadata, errors, or excessive envelopes', () => {
  const out = JSON.stringify({ items: [{ Json: { conversationMessage: correspondence } }] });
  expect(sentConversationMessage({ name: '@lilka-workspace/execute_tool', input: JSON.stringify({ name: 'read_conversation_messages' }), out })).toBeNull();
  expect(sentConversationMessage({ name: '@other/execute_tool', input: JSON.stringify({ name: 'send_message_to_conversation' }), out })).toBeNull();
  expect(sentConversationMessage({ name: '@lilka-workspace/execute_tool', input: '{', out })).toBeNull();
  expect(
    sentConversationMessage({
      name: '@lilka-workspace/execute_tool',
      input: JSON.stringify({ name: 'send_message_to_conversation' }),
      out: JSON.stringify({ success: false, items: [{ Json: { conversationMessage: correspondence } }] }),
    }),
  ).toBeNull();
  let nested: unknown = { conversationMessage: correspondence };
  for (let index = 0; index < 12; index++) nested = { Json: nested };
  expect(sentConversationMessage({ name: 'message_subagent', out: JSON.stringify(nested) })).toBeNull();
});

it('shows native spawn single and ACP team deliveries with all child links and no duplicate aggregate receipt', async () => {
  const { createRoot } = await import('react-dom/client');
  const { MemoryRouter } = await import('react-router-dom');
  const container = document.createElement('div');
  const root = createRoot(container);
  const second = { ...correspondence, targetConversationId: 'second-child', targetConversationTitle: 'Second child', message: 'A separate bounded task.' };
  const member = (metadata: typeof correspondence) => ({
    success: true,
    subagentId: metadata.targetConversationId,
    conversationId: metadata.targetConversationId,
    targetAgentId: 'persisted-agent',
    text: 'Finished',
    conversationMessage: metadata,
  });
  const fixtures = [
    { name: 'spawn_subagent', input: '{}', out: JSON.stringify(member(correspondence)), links: 1 },
    {
      name: '@lilka-workspace/execute_tool',
      input: JSON.stringify({ name: 'spawn_subagent_team', args: { tasks: [] } }),
      out: JSON.stringify({
        items: [
          {
            Json: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({ success: true, conversationMessage: correspondence, results: [member(correspondence), member(second)] }),
                },
              ],
            },
          },
        ],
      }),
      links: 2,
    },
    {
      name: 'lilka-workspace: execute_tool',
      input: JSON.stringify({ providerIdentifier: 'lilka-workspace', toolName: 'execute_tool', args: { name: 'spawn_subagent_team', args: {} } }),
      out: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ subagents: [member(correspondence), member(second)] }) }] }),
      links: 2,
    },
  ];
  try {
    for (const fixture of fixtures) {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <AgentMsg
              projectId="fixture-project"
              agentName="Agent"
              agentColor="red"
              agentAvatar="A"
              body=""
              parts={[
                { type: 'tool-call', toolCall: { id: 'spawn-call', status: 'done', ...fixture } },
                { type: 'tool-call', toolCall: { id: 'spawn-call', status: 'done', ...fixture } },
              ]}
            />
          </MemoryRouter>,
        ),
      );
      const links = [...container.querySelectorAll('a')];
      expect(links).toHaveLength(fixture.links);
      expect(links[0]?.getAttribute('href')).toBe('/projects/fixture-project/work?conversation=target-id');
      expect(container.textContent).toContain(correspondence.message);
      if (fixture.links === 2) expect(links[1]?.getAttribute('href')).toBe('/projects/fixture-project/work?conversation=second-child');
      expect(container.querySelector('[data-activity-dropdown-content]')).toBeNull();
    }
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('shows only delivered team members after partial failure and never invents child IDs from spawn result fields', async () => {
  const delivered = { success: true, conversationMessage: correspondence };
  const failed = {
    success: false,
    error: 'Not delivered',
    conversationMessage: { ...correspondence, targetConversationId: 'failed-child', targetConversationTitle: 'Failed child' },
  };
  const tool = {
    name: 'spawn_subagent_team',
    status: 'error',
    out: JSON.stringify({
      success: false,
      results: [delivered, failed, { subagentId: 'missing-provenance', conversationId: 'missing-provenance', text: 'No receipt' }],
    }),
  };
  expect(sentConversationMessages(tool)).toEqual([correspondence]);
  expect(
    sentConversationMessages({
      name: 'spawn_subagent',
      out: JSON.stringify({ success: true, subagentId: 'unproven-child', conversationId: 'unproven-child' }),
    }),
  ).toEqual([]);
  expect(sentConversationMessages({ ...tool, status: 'running' })).toEqual([]);
  expect(sentConversationMessages({ ...tool, status: 'denied' })).toEqual([]);
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <AgentMsg agentName="Agent" agentColor="red" agentAvatar="A" body="" tools={[{ ...tool, status: 'error', id: 'partial-team', input: '{}' }]} />,
      ),
    );
    expect(container.textContent).toContain('Message sent to Implementation chat');
    expect(container.textContent).not.toContain('Failed child');
    expect(container.querySelectorAll('a')).toHaveLength(1);
  } finally {
    await act(async () => root.unmount());
  }
});

it('shows durable delivery independently of execution and suppresses the matching ordinary tool result', async () => {
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    for (const executionStatus of ['processing', 'completed', 'failed', 'cancelled'] as const) {
      const result = {
        receiptId: 'receipt-1',
        sourceMessageId: 'source-message',
        messageId: 'target-message',
        deliveryStatus: 'received',
        executionStatus,
        conversationMessage: correspondence,
        text: executionStatus === 'completed' ? 'The contract is compatible.' : '',
        ...(executionStatus === 'failed' ? { error: 'Provider failed after delivery', success: false } : {}),
      };
      const persisted = {
        name: 'message_subagent',
        id: 'durable',
        input: '{}',
        out: JSON.stringify({ ...result, durableReceipt: true }),
        status: 'done' as const,
      };
      const original = {
        name: '@lilka-workspace/execute_tool',
        id: 'ordinary',
        input: JSON.stringify({ name: 'message_subagent', args: {} }),
        out: JSON.stringify({ items: [{ Json: { content: [{ type: 'text', text: JSON.stringify(result) }] } }] }),
        status: 'done' as const,
      };
      await act(async () => root.render(<AgentMsg agentName="Agent" agentColor="red" agentAvatar="A" body="" tools={[persisted, original]} />));
      expect(container.querySelectorAll('a')).toHaveLength(1);
      expect(container.textContent).toContain(correspondence.message);
      expect(container.textContent).toContain('Received by the chat');
      expect(container.querySelector('[data-testid="subagent-delivery-receipt"]')?.getAttribute('data-execution-status')).toBe(executionStatus);
      expect(container.querySelector('a')?.getAttribute('href')).toBe('?conversation=target-id');
      if (executionStatus === 'failed') expect(container.textContent).toContain('Provider failed after delivery');
      if (executionStatus === 'completed') expect(container.textContent).toContain('The contract is compatible.');
    }
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('requires a complete durable receipt and never invents delivered status for unproven errors', () => {
  const result = {
    receiptId: 'receipt-1',
    sourceMessageId: 'source-message',
    messageId: 'target-message',
    deliveryStatus: 'received',
    executionStatus: 'failed',
    conversationMessage: correspondence,
    error: 'Failed',
    durableReceipt: true,
  };
  expect(sentConversationMessages({ name: 'message_subagent', status: 'error', out: JSON.stringify(result) })[0]?.deliveryReceipt?.executionStatus).toBe(
    'failed',
  );
  expect(sentConversationMessages({ name: 'message_subagent', out: JSON.stringify({ ...result, durableReceipt: false }) })).toEqual([]);
  expect(sentConversationMessages({ name: 'message_subagent', out: JSON.stringify({ ...result, messageId: undefined }) })).toEqual([]);
  expect(sentConversationMessages({ name: 'message_subagent', out: JSON.stringify({ ...result, deliveryStatus: 'pending' }) })).toEqual([]);
  expect(
    sentConversationMessages({ name: 'message_subagent', status: 'error', out: JSON.stringify({ error: 'Failed', conversationMessage: correspondence }) }),
  ).toEqual([]);
});
