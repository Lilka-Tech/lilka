import { describe, expect, it } from 'bun:test';
import {
  displayChatAgentName,
  findDefaultChatAgent,
  isBuiltInChatAgent,
  resolveChatAgentSelection,
} from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';

describe('AgentAgencyPicker helpers', () => {
  it('preserves the persisted conversation target even when it is outside the project picker', () => {
    expect((resolveChatAgentSelection as any)([{ id: 'project-agent' }], 'project-agent', 'global-target')).toBe('global-target');
    expect((resolveChatAgentSelection as any)([], null, 'unavailable-target')).toBe('unavailable-target');
  });

  it('does not visually select another agent when the persisted target is unavailable', async () => {
    const { Window } = await import('happy-dom');
    const { act, createElement } = await import('react');
    const browser = new Window();
    const names = ['window', 'document', 'navigator', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT'];
    const previous = Object.fromEntries(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      navigator: browser.navigator,
      HTMLElement: browser.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const { createRoot } = await import('react-dom/client');
    const { AgentPicker } = await import('@/client/lilka/components/molecules/AgentPicker/AgentPicker');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    let selected: string | null = null;
    try {
      await act(async () =>
        root.render(
          createElement(AgentPicker, {
            value: 'missing',
            agents: [{ id: 'available', name: 'Available' }],
            onChange: (id) => {
              selected = id;
            },
            compact: true,
          }),
        ),
      );
      const select = container.querySelector('select')!;
      expect(select.value).toBe('missing');
      expect(select.selectedOptions[0].textContent).toBe('Agent unavailable');
      expect(selected).toBeNull();
      await act(async () => {
        select.value = 'available';
        select.dispatchEvent(new browser.Event('change', { bubbles: true }) as any);
      });
      expect(selected).toBe('available');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      await browser.happyDOM.abort();
      for (const name of names) {
        const descriptor = previous[name];
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete (globalThis as any)[name];
      }
    }
  });

  it('omits the ACP suffix on agent labels when an agent uses ACP as its engine', async () => {
    const { Window } = await import('happy-dom');
    const { act, createElement } = await import('react');
    const browser = new Window();
    const names = ['window', 'document', 'navigator', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT'];
    const previous = Object.fromEntries(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      navigator: browser.navigator,
      HTMLElement: browser.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const { createRoot } = await import('react-dom/client');
    const { AgentPicker } = await import('@/client/lilka/components/molecules/AgentPicker/AgentPicker');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          createElement(AgentPicker, {
            value: 'agent-acp',
            agents: [
              { id: 'agent-acp', name: 'lilkagent', type: 'internal', executionSequence: [{ type: 'acp' }] },
              { id: 'direct-acp', name: 'OpenCode', type: 'acp_direct', executionSequence: [{ type: 'acp' }] },
            ],
            onChange: () => undefined,
            compact: true,
          }),
        ),
      );
      const optionTexts = [...container.querySelectorAll('option')].map((option) => option.textContent?.trim());
      expect(optionTexts).toContain('lilkagent');
      expect(optionTexts).toContain('OpenCode');
      expect(optionTexts.some((text) => text?.includes('ACP'))).toBe(false);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      await browser.happyDOM.abort();
      for (const name of names) {
        const descriptor = previous[name];
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete (globalThis as any)[name];
      }
    }
  });

  it('recognizes lilkagent as the default chat agent', () => {
    const agents = [
      { id: 'other', name: 'Researcher' },
      { id: 'default', name: 'lilkagent' },
    ];
    expect(findDefaultChatAgent(agents)?.id).toBe('default');
  });

  it('still recognizes legacy Assistente Geral as the default chat agent', () => {
    const agents = [
      { id: 'custom', name: 'Custom' },
      { id: 'default', name: 'Assistente Geral' },
      { id: 'legacy', name: 'Lilka' },
    ];

    expect(findDefaultChatAgent(agents)?.id).toBe('default');
    expect(isBuiltInChatAgent({ name: 'Assistente Geral' })).toBe(true);
    expect(displayChatAgentName('lilkagent')).toBe('Lil K-agent');
    expect(displayChatAgentName('Assistente Geral')).toBe('Lil K-agent');
  });

  it('resolves chat agent selection to the first available agent', () => {
    const agents = [
      { id: 'first', name: 'First' },
      { id: 'second', name: 'Second' },
    ];

    expect(resolveChatAgentSelection(agents, null)).toBe('first');
    expect(resolveChatAgentSelection(agents, 'second')).toBe('second');
    expect(resolveChatAgentSelection(agents, 'missing')).toBe('first');
    expect(resolveChatAgentSelection([], null)).toBeNull();
  });
});

it('allows an unbound persisted chat to pick an agent after project agents load without replacing a defined target', () => {
  expect(resolveChatAgentSelection([], null, undefined)).toBeNull();
  expect(resolveChatAgentSelection([{ id: 'loaded-project-agent' }], null, undefined)).toBe('loaded-project-agent');
  expect(resolveChatAgentSelection([{ id: 'loaded-project-agent' }], null, 'unavailable-existing-target')).toBe('unavailable-existing-target');
});
