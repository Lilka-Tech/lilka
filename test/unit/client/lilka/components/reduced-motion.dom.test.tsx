import { describe, expect, it } from 'bun:test';
import { useState } from 'react';
import type { AgentSidebarItem } from '@/client/lilka/utils/agentPresentation';
import { renderWithProviders, useClientDom } from '../../../../harnesses/client-dom.harness';

describe('Motion primitives and reduced-motion contract', () => {
  useClientDom();

  it('exports Reveal, Stagger, and motion tokens from the motion barrel', async () => {
    const motion = await import('@/client/lilka/components/motion');
    expect(typeof motion.Reveal).toBe('function');
    expect(typeof motion.Stagger).toBe('function');
    expect(motion.motionDurations.base).toBe(220);
    expect(motion.motionEasings.out).toBe('var(--ease-out)');
  });

  it('Reveal and Stagger animate with motion enabled and render static under prefers-reduced-motion', async () => {
    const [{ Reveal }, { Stagger }] = await Promise.all([
      import('@/client/lilka/components/motion/Reveal'),
      import('@/client/lilka/components/motion/Stagger'),
    ]);

    const view = await renderWithProviders(
      <div>
        <Reveal>preserved</Reveal>
        <Stagger>
          <span>a</span>
          <span>b</span>
          <span>c</span>
        </Stagger>
      </div>,
      { reducedMotion: false },
    );

    const motionNodes = [...view.container.querySelectorAll<HTMLElement>('[data-motion]')];
    expect(motionNodes).toHaveLength(4);
    expect(motionNodes[0]?.getAttribute('data-motion')).toBe('reveal');
    expect(motionNodes[0]?.style.transition).toContain('opacity');
    expect(motionNodes[0]?.textContent).toBe('preserved');
    expect(motionNodes.slice(1).every((el) => el.getAttribute('data-motion') === 'reveal')).toBe(true);

    await view.setReducedMotion(true);
    const staticNodes = [...view.container.querySelectorAll<HTMLElement>('[data-motion]')];
    expect(staticNodes).toHaveLength(4);
    expect(staticNodes.every((el) => el.getAttribute('data-motion') === 'static')).toBe(true);
    expect(staticNodes[0]?.style.transition).toBe('');
    expect(staticNodes[0]?.textContent).toBe('preserved');
  });

  it('atoms and molecules drop animations while keeping full interactivity under prefers-reduced-motion', async () => {
    const [{ Button }, { Chip }, { Dot }, { Card }, { EmptyState }, { EntityListItem }, { Toggle }] = await Promise.all([
      import('@/client/lilka/components/atoms/Button/Button'),
      import('@/client/lilka/components/atoms/Chip/Chip'),
      import('@/client/lilka/components/atoms/Dot/Dot'),
      import('@/client/lilka/components/molecules/Card/Card'),
      import('@/client/lilka/components/ui/empty-state'),
      import('@/client/lilka/components/molecules/EntityListItem/EntityListItem'),
      import('@/client/lilka/components/molecules/Toggle/Toggle'),
    ]);

    function SettingsToggleProbe() {
      const [on, setOn] = useState(false);
      return <Toggle on={on} ariaLabel="Reduced motion switch" onChange={setOn} />;
    }

    const view = await renderWithProviders(
      <div>
        <Button>Static Button</Button>
        <Chip>tag</Chip>
        <Dot status="run" />
        <Card title="Card Title">
          <p>keep</p>
        </Card>
        <EmptyState icon="Sparkles" title="Nothing here yet" description="Empty" role="status" />
        <EntityListItem name="Agent B" onClick={() => {}} />
        <SettingsToggleProbe />
      </div>,
      { reducedMotion: true },
    );

    const btn = view.container.querySelector('button.lk-btn') as HTMLButtonElement;
    expect(btn.getAttribute('data-motion')).toBe('static');

    const chip = view.container.querySelector('.lk-chip') as HTMLElement;
    expect(chip.getAttribute('data-motion')).toBe('reduce');

    const dot = view.container.querySelector('.lk-dot') as HTMLElement;
    expect(dot.getAttribute('aria-hidden')).toBe('true');
    expect(dot.getAttribute('data-motion')).toBe('reduce');

    const card = view.container.querySelector('[data-motion="static"]') as HTMLElement;
    expect(card).not.toBeNull();
    expect(view.container.textContent).toContain('keep');

    const status = view.container.querySelector('[role="status"]') as HTMLElement;
    expect(status.getAttribute('data-motion')).toBe('static');
    expect(status.style.transition).toBe('');

    const entityBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.textContent ?? '').includes('Agent B'))!;
    expect(entityBtn.style.transition).toBe('none');

    const toggle = view.container.querySelector('[role="switch"]') as HTMLButtonElement;
    const track = toggle.querySelector('[aria-hidden="true"]') as HTMLElement;
    const thumb = toggle.querySelector('span span') as HTMLElement;
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(track.style.transition).toBe('none');
    expect(thumb.style.transition).toBe('none');
    await view.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });

  it('ChatInput, AgentsSidebar, and StreamingIndicator degrade cleanly under prefers-reduced-motion', async () => {
    const [{ ChatInput }, { AgentsSidebar }, { StreamingIndicator }, { ConversationProgressContext }] = await Promise.all([
      import('@/client/lilka/components/molecules/ChatInput/ChatInput'),
      import('@/client/lilka/features/chat/components/AgentsSidebar/AgentsSidebar'),
      import('@/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator'),
      import('@/client/lilka/contexts/ConversationProgressContext'),
    ]);

    const agents: AgentSidebarItem[] = [
      { id: 'a1', name: 'Alpha', description: null, type: 'user', acpCommand: null, acpProvider: null, model: null, displayName: null },
      { id: 'a2', name: 'Beta', description: null, type: 'user', acpCommand: null, acpProvider: null, model: null, displayName: null },
    ];

    let sent = 0;
    let selected: string | null = null;
    const view = await renderWithProviders(
      <div>
        <ChatInput value="hi" onChange={() => {}} onSend={() => (sent += 1)} attachments={[]} onRemoveAttachment={() => {}} />
        <AgentsSidebar agents={agents} activeAgentId={null} onSelectAgent={(id) => (selected = id)} onNewAgent={() => {}} />
        <ConversationProgressContext.Provider value={{ phase: 'generating', startedAt: new Date().toISOString() }}>
          <StreamingIndicator />
        </ConversationProgressContext.Provider>
      </div>,
      { reducedMotion: true },
    );

    const sendBtn = view.container.querySelector('[data-motion][aria-keyshortcuts="Enter"]') as HTMLButtonElement;
    expect(sendBtn.getAttribute('data-motion')).toBe('static');
    await view.click(sendBtn);
    expect(sent).toBe(1);

    expect(view.container.querySelectorAll('[data-motion="reveal"]').length).toBe(0);
    expect(view.container.querySelectorAll('[data-motion="static"]').length).toBeGreaterThanOrEqual(2);
    const betaBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button[aria-label]')].find((b) =>
      (b.getAttribute('aria-label') ?? '').includes('Beta'),
    )!;
    await view.click(betaBtn);
    expect(selected).toBe('a2');

    const phrase = view.container.querySelector('.lk-streaming-phrase') as HTMLElement;
    expect(phrase.getAttribute('data-motion')).toBe('reduce');
    expect(phrase.textContent).toBe('Generating response…');
    expect(view.container.querySelector('[role="status"]')?.getAttribute('aria-live')).toBe('polite');
  });
});
