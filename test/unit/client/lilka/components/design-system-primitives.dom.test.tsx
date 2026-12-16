import { describe, expect, it } from 'bun:test';
import { resolveStreamingStatusPhrases } from '@/client/lilka/components/molecules/StreamingIndicator/streaming-status-phrases';
import type { AgentSidebarItem } from '@/client/lilka/utils/agentPresentation';
import { act, renderWithProviders, useClientDom } from '../../../../harnesses/client-dom.harness';

const realSetTimeout = globalThis.setTimeout;
const settleStatusDebounce = () => new Promise<void>((resolve) => realSetTimeout(resolve, 750));

describe('Design system primitives (atoms, molecules, surfaces)', () => {
  useClientDom();

  it('Button preserves variant, aria, type, click behavior, and disabled state', async () => {
    const { Button } = await import('@/client/lilka/components/atoms/Button/Button');
    let clicks = 0;
    const view = await renderWithProviders(
      <Button variant="accent" aria-label="send" onClick={() => (clicks += 1)}>
        Go
      </Button>,
    );
    const btn = view.container.querySelector('button') as HTMLButtonElement;
    expect(btn.className).toContain('lk-btn');
    expect(btn.className).toContain('lk-accent');
    expect(btn.getAttribute('aria-label')).toBe('send');
    expect(btn.getAttribute('type')).toBe('button');
    expect(btn.getAttribute('data-motion')).toBe('press');
    expect(btn.style.transition).toContain('transform');
    await view.click(btn);
    expect(clicks).toBe(1);

    await view.rerender(
      <Button disabled onClick={() => (clicks += 1)}>
        Go
      </Button>,
    );
    expect(btn.disabled).toBe(true);
    await view.click(btn);
    expect(clicks).toBe(1);
  });

  it('Chip, Dot, Kbd, and Tooltip preserve classes, aria attributes, and child props', async () => {
    const [{ Chip }, { Dot }, { Kbd }, { Tooltip }] = await Promise.all([
      import('@/client/lilka/components/atoms/Chip/Chip'),
      import('@/client/lilka/components/atoms/Dot/Dot'),
      import('@/client/lilka/components/atoms/Kbd/Kbd'),
      import('@/client/lilka/components/atoms/Tooltip/Tooltip'),
    ]);

    const view = await renderWithProviders(
      <div>
        <Chip tone="accent" aria-label="tag">
          hi
        </Chip>
        <Dot status="run" ariaLabel="running" />
        <Kbd className="extra">⌘K</Kbd>
        <Tooltip label="hint">
          <button type="button">child</button>
        </Tooltip>
      </div>,
    );

    const chip = view.container.querySelector('.lk-chip') as HTMLElement;
    expect(chip.className).toContain('lk-accent');
    expect(chip.getAttribute('aria-label')).toBe('tag');
    expect(chip.getAttribute('data-motion')).toBe('full');
    expect(chip.textContent).toContain('hi');

    const dot = view.container.querySelector('.lk-dot') as HTMLElement;
    expect(dot.className).toContain('lk-run');
    expect(dot.getAttribute('aria-label')).toBe('running');
    expect(dot.getAttribute('role')).toBe('img');
    expect(dot.getAttribute('data-motion')).toBe('full');

    const kbd = view.container.querySelector('.lk-kbd') as HTMLElement;
    expect(kbd.className).toContain('extra');
    expect(kbd.textContent).toBe('⌘K');
    expect(kbd.getAttribute('data-motion')).toBe('full');

    const tipBtn = view.container.querySelector('button') as HTMLElement;
    expect(tipBtn.getAttribute('data-tip')).toBe('hint');
    expect(tipBtn.textContent).toBe('child');
  });

  it('Card preserves slots and CollapsibleCard toggles body while preserving aria-expanded', async () => {
    const { Card, CollapsibleCard } = await import('@/client/lilka/components/molecules/Card/Card');
    const view = await renderWithProviders(
      <div>
        <Card title="Title" subtitle="Sub" right={<span>R</span>}>
          <p>body</p>
        </Card>
        <CollapsibleCard title="Section" defaultExpanded>
          <p>collapsible-content</p>
        </CollapsibleCard>
      </div>,
    );

    const motionCard = view.container.querySelector('[data-motion]') as HTMLElement;
    expect(motionCard.getAttribute('data-motion')).toBe('reveal');
    expect(view.container.textContent).toContain('Title');
    expect(view.container.textContent).toContain('Sub');
    expect(view.container.textContent).toContain('R');
    expect(view.container.textContent).toContain('body');

    const chevron = view.container.querySelector('[aria-expanded]') as HTMLButtonElement;
    expect(chevron.getAttribute('aria-expanded')).toBe('true');
    expect(view.container.textContent).toContain('collapsible-content');
    await view.click(chevron);
    expect(chevron.getAttribute('aria-expanded')).toBe('false');
    expect(view.container.textContent).not.toContain('collapsible-content');
  });

  it('EmptyState renders title, description, role, motion state, and fires action callback', async () => {
    const { EmptyState } = await import('@/client/lilka/components/ui/empty-state');
    let clicks = 0;
    const view = await renderWithProviders(
      <EmptyState
        icon="Sparkles"
        title="Nothing here yet"
        description="Create your first item to get started."
        role="status"
        actions={[{ label: 'Create', variant: 'primary', onClick: () => (clicks += 1) }]}
      />,
    );

    expect(view.container.textContent).toContain('Nothing here yet');
    expect(view.container.textContent).toContain('Create your first item to get started.');
    const statusEl = view.container.querySelector('[role="status"]') as HTMLElement;
    expect(statusEl).not.toBeNull();
    expect(statusEl.getAttribute('data-motion')).toBe('reveal');

    const button = [...view.container.querySelectorAll('button')].find((b) => b.textContent === 'Create') as HTMLButtonElement;
    expect(button).toBeTruthy();
    await view.click(button);
    expect(clicks).toBe(1);
  });

  it('EntityListItem and StatusChip preserve aria, active state, and callbacks', async () => {
    const [{ EntityListItem }, { StatusChip }] = await Promise.all([
      import('@/client/lilka/components/molecules/EntityListItem/EntityListItem'),
      import('@/client/lilka/components/molecules/StatusChip/StatusChip'),
    ]);

    let clicked = 0;
    const view = await renderWithProviders(
      <div>
        <EntityListItem name="Agent A" typeLabel="AGENTE" meta="ready" active onClick={() => (clicked += 1)} />
        <StatusChip status="running" />
      </div>,
    );

    const btn = view.container.querySelector('button') as HTMLButtonElement;
    expect(btn.getAttribute('aria-current')).toBe('true');
    expect(btn.getAttribute('aria-label')).toContain('AGENTE');
    expect(btn.getAttribute('aria-label')).toContain('Agent A');
    await view.click(btn);
    expect(clicked).toBe(1);

    const chip = view.container.querySelector('.lk-chip') as HTMLElement;
    expect(chip).not.toBeNull();
    expect(chip.getAttribute('aria-label')).toBeTruthy();
    expect((chip.textContent ?? '').length).toBeGreaterThan(0);
  });

  it('Toggle and Slider preserve controlled aria attributes, disabled state, and onChange', async () => {
    const [{ Toggle }, { Slider }] = await Promise.all([
      import('@/client/lilka/components/molecules/Toggle/Toggle'),
      import('@/client/lilka/components/molecules/Slider/Slider'),
    ]);

    let toggleNext: boolean | undefined;
    let disabledCalled = false;
    let sliderValue: number | undefined;
    const view = await renderWithProviders(
      <div>
        <Toggle on={false} ariaLabel="dark mode" onChange={(v) => (toggleNext = v)} />
        <Toggle on={false} ariaLabel="locked switch" disabled onChange={() => (disabledCalled = true)} />
        <Slider label="Temp" value={0.5} min={0} max={1} step={0.1} onChange={(v) => (sliderValue = v)} />
      </div>,
    );

    const [activeToggle, disabledToggle] = [...view.container.querySelectorAll<HTMLButtonElement>('[role="switch"]')];
    expect(activeToggle?.getAttribute('aria-checked')).toBe('false');
    expect(activeToggle?.getAttribute('aria-label')).toBe('dark mode');
    await view.click(activeToggle!);
    expect(toggleNext).toBe(true);

    expect(disabledToggle?.disabled).toBe(true);
    await view.click(disabledToggle!);
    expect(disabledCalled).toBe(false);

    const range = view.container.querySelector('input[type="range"]') as HTMLInputElement;
    expect(range.getAttribute('aria-label')).toBe('Temp');
    expect(range.getAttribute('aria-valuetext')).toBe('0.5');
    await view.type(range, '0.7');
    expect(sliderValue).toBeCloseTo(0.7, 5);
  });

  it('ChatInput fires onSend when non-empty and stays disabled when empty', async () => {
    const { ChatInput } = await import('@/client/lilka/components/molecules/ChatInput/ChatInput');
    let sent = 0;
    const view = await renderWithProviders(
      <ChatInput value="hello" onChange={() => {}} onSend={() => (sent += 1)} attachments={[]} onRemoveAttachment={() => {}} />,
    );

    const getSendBtn = () => view.container.querySelector('[data-motion][aria-keyshortcuts="Enter"]') as HTMLButtonElement;
    expect(getSendBtn().getAttribute('data-motion')).toBe('press');
    expect(getSendBtn().disabled).toBe(false);
    await view.click(getSendBtn());
    expect(sent).toBe(1);

    await view.rerender(<ChatInput value="" onChange={() => {}} onSend={() => (sent += 1)} attachments={[]} onRemoveAttachment={() => {}} />);
    expect(getSendBtn().disabled).toBe(true);
    await view.click(getSendBtn());
    expect(sent).toBe(1);
  });

  it('AgentsSidebar renders staggered agent items and fires selection on click', async () => {
    const { AgentsSidebar } = await import('@/client/lilka/features/chat/components/AgentsSidebar/AgentsSidebar');
    const agents: AgentSidebarItem[] = [
      { id: 'a1', name: 'Alpha', description: null, type: 'user', acpCommand: null, acpProvider: null, model: null, displayName: null },
      { id: 'a2', name: 'Beta', description: null, type: 'user', acpCommand: null, acpProvider: null, model: null, displayName: null },
    ];
    let selected: string | null = null;
    const view = await renderWithProviders(
      <AgentsSidebar agents={agents} activeAgentId={null} onSelectAgent={(id) => (selected = id)} onNewAgent={() => {}} />,
    );

    const alphaBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button[aria-label]')].find((b) =>
      (b.getAttribute('aria-label') ?? '').includes('Alpha'),
    );
    expect(alphaBtn).toBeDefined();
    expect(view.container.querySelectorAll('[data-motion="reveal"]').length).toBeGreaterThanOrEqual(2);
    await view.click(alphaBtn!);
    expect(selected).toBe('a1');
  });
});

describe('StreamingIndicator phrases and lifecycle phases', () => {
  useClientDom();

  it('resolves configured phrases, interpolates tool names, and falls back on blank templates', () => {
    expect(resolveStreamingStatusPhrases('reasoning', { reasoning: 'Investigando\n\n Validando ' })).toEqual(['Investigando', 'Validando']);
    expect(resolveStreamingStatusPhrases('tool-calling', { toolCalling: 'Consultando {tool}' }, 'search_files')).toEqual(['Consultando search_files']);
    expect(resolveStreamingStatusPhrases('connecting', { connecting: '\n  \n' })).toEqual(['Preparing context']);
  });

  it('renders factual submission/preparation phases immediately without fabricated reasoning', async () => {
    const [{ StreamingIndicator }, { ConversationProgressContext }] = await Promise.all([
      import('@/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator'),
      import('@/client/lilka/contexts/ConversationProgressContext'),
    ]);

    const view = await renderWithProviders(
      <ConversationProgressContext.Provider value={{ phase: 'submitting' }}>
        <StreamingIndicator />
      </ConversationProgressContext.Provider>,
    );

    for (const [phase, label] of [
      ['submitting', 'Sending…'],
      ['preparing', 'Preparing model…'],
      ['waiting-provider', 'Waiting for model…'],
    ] as const) {
      await view.rerender(
        <ConversationProgressContext.Provider value={{ phase }}>
          <StreamingIndicator />
        </ConversationProgressContext.Provider>,
      );
      expect(view.container.querySelector('[role="status"]')?.textContent).toBe(label);
      expect(view.container.textContent).not.toContain('Thinking');
      expect(view.container.textContent).not.toContain('Building');
    }
  });

  it('transitions deterministically across waiting, tool-calling, generating, and finalizing phases', async () => {
    const [{ StreamingIndicator }, { ConversationProgressContext }] = await Promise.all([
      import('@/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator'),
      import('@/client/lilka/contexts/ConversationProgressContext'),
    ]);

    const startedAt = new Date(Date.now() - 20_000).toISOString();
    const view = await renderWithProviders(
      <ConversationProgressContext.Provider value={{ phase: 'waiting-provider', startedAt }}>
        <StreamingIndicator />
      </ConversationProgressContext.Provider>,
    );

    const status = view.container.querySelector('[role="status"]')!;
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toBe('Waiting for model…');
    const phrase = view.container.querySelector('.lk-streaming-phrase')!;
    expect(phrase.getAttribute('data-motion')).toBe('full');
    expect(view.container.textContent).not.toContain('Running time');
    expect(view.container.textContent).not.toContain('Start time');
    expect(view.container.textContent).not.toContain('No new events');
    expect(view.container.querySelector('[aria-live="off"]')).toBeNull();

    await view.rerender(
      <ConversationProgressContext.Provider value={{ phase: 'tool-calling', toolName: 'search_files', startedAt }}>
        <StreamingIndicator />
      </ConversationProgressContext.Provider>,
    );
    await act(async () => settleStatusDebounce());
    expect(view.container.querySelector('[role="status"]')?.textContent).toContain('search_files');

    await view.rerender(
      <ConversationProgressContext.Provider value={{ phase: 'generating', runId: 'run-1', startedAt }}>
        <StreamingIndicator />
      </ConversationProgressContext.Provider>,
    );
    await act(async () => settleStatusDebounce());
    expect(view.container.querySelector('[role="status"]')?.textContent).toBe('Generating response…');

    await view.rerender(
      <ConversationProgressContext.Provider value={{ phase: 'finalizing', startedAt }}>
        <StreamingIndicator />
      </ConversationProgressContext.Provider>,
    );
    await act(async () => settleStatusDebounce());
    expect(view.container.querySelector('[role="status"]')?.textContent).toBe('Saving response…');
    expect(view.container.textContent).not.toContain('Finalizing the execution record');
  });
});
