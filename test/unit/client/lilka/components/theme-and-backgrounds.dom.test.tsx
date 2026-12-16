import { describe, expect, it, spyOn } from 'bun:test';
import type { ReactNode } from 'react';
import { AppearanceBackgroundDefinitionSchema } from '@/server/shared/schemas/appearance-schemas';
import { renderWithProviders, useClientDom } from '../../../../harnesses/client-dom.harness';

const RAW_HEX = /#[0-9a-fA-F]{3,8}\b/;
const RAW_RGB_HSL = /\b(?:rgb|rgba|hsl|hsla)\(/;

function assertNoHardCodedColors(root: HTMLElement) {
  const styled = [...root.querySelectorAll<HTMLElement>('[style]')];
  if (root.getAttribute('style')) styled.unshift(root);
  for (const el of styled) {
    const style = el.getAttribute('style') ?? '';
    expect(style).not.toMatch(RAW_HEX);
    expect(style).not.toMatch(RAW_RGB_HSL);
  }
}

const LEGACY_EFFECTS = [
  'none',
  'dots',
  'grid',
  'lines',
  'noise',
  'particles',
  'orb',
  'gradient-flow',
  'aurora',
  'rb-aurora',
  'rb-soft-aurora',
  'rb-particles',
  'rb-plasma',
  'rb-grainient',
  'rb-light-rays',
  'rb-waves',
  'rb-threads',
  'rb-ripple-grid',
] as const;

function makeDefinition(effect: string) {
  return AppearanceBackgroundDefinitionSchema.parse({
    manifestVersion: '1.0',
    effect,
    kind:
      effect === 'none'
        ? 'none'
        : ['dots', 'grid', 'lines', 'noise'].includes(effect)
          ? 'static'
          : ['orb', 'rb-ripple-grid'].includes(effect)
            ? 'reactive'
            : 'ambient',
    renderer: effect.startsWith('rb-') ? 'react-bits' : ['particles', 'orb'].includes(effect) ? 'canvas2d' : 'css',
    colors: ['#123456', '#654321'],
    opacity: 0.2,
    scale: 24,
    intensity: 0.5,
    speed: 1,
    reactive: true,
  });
}

describe('Theme parity and static background contract', () => {
  const dom = useClientDom();

  it('renders Button, Card, and EmptyState in both dark and light themes using token-only colors', async () => {
    const [{ Button }, { Card }, { EmptyState }] = await Promise.all([
      import('@/client/lilka/components/atoms/Button'),
      import('@/client/lilka/components/molecules/Card/Card'),
      import('@/client/lilka/components/ui/empty-state'),
    ]);

    const sample = (
      <div>
        <Button variant="accent">Go</Button>
        <Card title="Card title" subtitle="Sub">
          <span>body</span>
        </Card>
        <EmptyState icon="Agents" title="Nothing here" description="Create one to get started" />
      </div>
    );

    for (const dark of [true, false]) {
      document.documentElement.classList.toggle('dark', dark);
      const view = await renderWithProviders(sample, { reducedMotion: true });
      expect(document.documentElement.classList.contains('dark')).toBe(dark);
      expect(view.container.querySelector('button.lk-btn')).not.toBeNull();
      expect(view.container.textContent).toContain('Card title');
      expect(view.container.textContent).toContain('Nothing here');
      assertNoHardCodedColors(view.container);
      await view.unmount();
    }
  });

  it('mounts only static CSS for every legacy effect without canvas or animation frames', async () => {
    const [{ BackgroundProvider }, { BackgroundCanvas, staticBackgroundStyle }, { ConversationReadabilityProvider }] = await Promise.all([
      import('@/client/lilka/features/appearance/backgrounds/BackgroundContext'),
      import('@/client/lilka/features/appearance/backgrounds/BackgroundCanvas'),
      import('@/client/lilka/contexts/ConversationReadabilityContext'),
    ]);

    const rows = LEGACY_EFFECTS.map((effect, index) => ({
      id: String(index),
      name: `Fixture ${effect}`,
      description: 'fixture',
      definition: makeDefinition(effect),
      isBuiltin: false,
      isActive: index === 1,
    }));

    const trpcHandlers = {
      'appearanceBackgroundRouter.queryActiveAppearanceBackground': () => rows[1],
    };

    const wrap = (child: ReactNode) => (
      <ConversationReadabilityProvider principal="static-test">
        <BackgroundProvider>{child}</BackgroundProvider>
      </ConversationReadabilityProvider>
    );

    const globalRafSpy = spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => {
      throw new Error('DECORATIVE_RAF_STARTED');
    });
    const windowRafSpy = spyOn(dom.getHandle().window, 'requestAnimationFrame').mockImplementation(() => {
      throw new Error('DECORATIVE_RAF_STARTED');
    });

    try {
      const view = await renderWithProviders(wrap(<BackgroundCanvas definition={makeDefinition('none')} />), { trpcHandlers });
      for (const effect of LEGACY_EFFECTS) {
        const def = makeDefinition(effect);
        await view.rerender(wrap(<BackgroundCanvas definition={def} />));
        expect(view.container.querySelector('canvas')).toBeNull();
        if (effect === 'none') {
          expect(view.container.children.length).toBe(0);
        } else {
          expect(view.container.querySelector('[data-background-renderer="css-static"]')).not.toBeNull();
        }
        expect(staticBackgroundStyle(def).animation).toBeUndefined();
      }
      expect(globalRafSpy).not.toHaveBeenCalled();
      expect(windowRafSpy).not.toHaveBeenCalled();

      const noiseStyle = staticBackgroundStyle(makeDefinition('noise'));
      expect(String(noiseStyle.backgroundImage)).toContain('feTurbulence');
      expect(Number(noiseStyle.opacity)).toBeGreaterThanOrEqual(0.18);
    } finally {
      globalRafSpy.mockRestore();
      windowRafSpy.mockRestore();
    }
  });

  it('BackgroundManager and ConversationReadabilityManager mount no live renderer, apply choices, and honor motion=off', async () => {
    localStorage.setItem('lilka:background-presets-migrated-v2', 'true');
    const [
      { BackgroundProvider },
      { BackgroundCanvas },
      { ConversationReadabilityProvider, useConversationReadability },
      { BackgroundManager },
      { ConversationReadabilityManager },
    ] = await Promise.all([
      import('@/client/lilka/features/appearance/backgrounds/BackgroundContext'),
      import('@/client/lilka/features/appearance/backgrounds/BackgroundCanvas'),
      import('@/client/lilka/contexts/ConversationReadabilityContext'),
      import('@/client/lilka/features/console/views/AppearanceView/BackgroundManager'),
      import('@/client/lilka/features/console/views/AppearanceView/ConversationReadabilityManager'),
    ]);

    const rows = LEGACY_EFFECTS.map((effect, index) => ({
      id: String(index),
      name: `Fixture ${effect}`,
      description: 'fixture',
      definition: makeDefinition(effect),
      isBuiltin: false,
      isActive: index === 1,
    }));
    const applied: string[] = [];
    const trpcHandlers = {
      'appearanceBackgroundRouter.queryAppearanceBackgrounds': () => rows,
      'appearanceBackgroundRouter.queryActiveAppearanceBackground': () => rows[1],
      'appearanceBackgroundRouter.activateAppearanceBackground': ({ id }: { id: string }) => {
        applied.push(id);
        return rows.find((r) => r.id === id) ?? null;
      },
    };

    const wrap = (child: ReactNode) => (
      <ConversationReadabilityProvider principal="static-controls-test">
        <BackgroundProvider>{child}</BackgroundProvider>
      </ConversationReadabilityProvider>
    );

    const view = await renderWithProviders(wrap(<BackgroundManager />), { trpcHandlers });
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('Fixture rb-threads');
    });
    expect(view.container.querySelector('[data-background-effect],canvas,[data-background-preview]')).toBeNull();

    const applyButton = [...view.container.querySelectorAll('button')].find((b) => !b.disabled)!;
    await view.click(applyButton);
    await view.waitFor(() => {
      expect(applied).toHaveLength(1);
    });

    await view.rerender(wrap(<ConversationReadabilityManager />));
    expect(view.container.querySelector('[data-background-effect],canvas,[aria-label="Conversation readability preview"]')).toBeNull();
    expect(view.container.querySelectorAll('select')).toHaveLength(3);

    function TurnOffMotion() {
      const { apply } = useConversationReadability();
      return (
        <button type="button" data-testid="turn-off" onClick={() => apply({ fontSize: 13.5, density: 'comfortable', motion: 'off' })}>
          off
        </button>
      );
    }

    await view.rerender(
      wrap(
        <div>
          <TurnOffMotion />
          <BackgroundCanvas definition={makeDefinition('rb-threads')} />
        </div>,
      ),
    );
    await view.click('[data-testid="turn-off"]');
    expect(view.container.querySelector('[data-background-effect]')).toBeNull();
  });
});
