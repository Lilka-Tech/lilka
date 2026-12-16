import { expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { AppearanceBackgroundDefinitionSchema } from '@/server/shared/schemas/appearance-schemas';

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  localStorage: browser.localStorage,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  Node: browser.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const effects = [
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
];
const definition = (effect: string) =>
  AppearanceBackgroundDefinitionSchema.parse({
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
const rows = effects.map((effect, index) => ({
  id: String(index),
  name: `Fixture ${effect}`,
  description: 'fixture',
  definition: definition(effect),
  isBuiltin: false,
  isActive: index === 1,
}));
const applied: string[] = [];
const utils = { invalidate: async () => {}, setData: () => {} };
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ appearanceBackgroundRouter: { queryAppearanceBackgrounds: utils, queryActiveAppearanceBackground: utils } }),
    appearanceBackgroundRouter: {
      queryAppearanceBackgrounds: { useQuery: () => ({ data: rows, isLoading: false }) },
      queryActiveAppearanceBackground: { useQuery: () => ({ data: rows[1] }) },
      activateAppearanceBackground: {
        useMutation: () => ({
          isPending: false,
          mutateAsync: async ({ id }: { id: string }) => {
            applied.push(id);
            return rows.find((r) => r.id === id);
          },
        }),
      },
    },
  },
}));
const { BackgroundProvider } = await import('@/client/lilka/features/appearance/backgrounds/BackgroundContext');
const { BackgroundCanvas, staticBackgroundStyle } = await import('@/client/lilka/features/appearance/backgrounds/BackgroundCanvas');
const { ConversationReadabilityProvider, useConversationReadability } = await import('@/client/lilka/contexts/ConversationReadabilityContext');
const { BackgroundManager } = await import('@/client/lilka/features/console/views/AppearanceView/BackgroundManager');
const { ConversationReadabilityManager } = await import('@/client/lilka/features/console/views/AppearanceView/ConversationReadabilityManager');
const wrap = (child: React.ReactNode) =>
  createElement(ConversationReadabilityProvider, { principal: 'static-test' }, createElement(BackgroundProvider, null, child));
test('real contexts mount only static CSS for all legacy effects, without animation frames or canvas', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  let frames = 0;
  const previous = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => {
    frames++;
    throw new Error('DECORATIVE_RAF_STARTED');
  };
  try {
    for (const effect of effects) {
      await act(() => root.render(wrap(createElement(BackgroundCanvas, { definition: definition(effect) }))));
      expect(host.querySelector('canvas')).toBeNull();
      if (effect === 'none') expect(host.children.length).toBe(0);
      else expect(host.querySelector('[data-background-renderer="css-static"]')).not.toBeNull();
      expect(staticBackgroundStyle(definition(effect)).animation).toBeUndefined();
    }
    expect(frames).toBe(0);
    const noiseStyle = staticBackgroundStyle(definition('noise'));
    expect(String(noiseStyle.backgroundImage)).toContain('feTurbulence');
    expect(Number(noiseStyle.opacity)).toBeGreaterThanOrEqual(0.18);
  } finally {
    await act(() => root.unmount());
    globalThis.requestAnimationFrame = previous;
  }
});
test('real selector and reading controls mount no renderer and still apply choices', async () => {
  localStorage.setItem('lilka:background-presets-migrated-v2', 'true');
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(() => root.render(wrap(createElement(BackgroundManager))));
    expect(host.querySelector('[data-background-effect],canvas,[data-background-preview]')).toBeNull();
    expect(host.textContent).toContain('Fixture rb-threads');
    const button = [...host.querySelectorAll('button')].find((b) => !b.disabled)!;
    await act(async () => {
      button.click();
      await Promise.resolve();
    });
    expect(applied).toHaveLength(1);
    await act(() => root.render(wrap(createElement(ConversationReadabilityManager))));
    expect(host.querySelector('[data-background-effect],canvas,[aria-label="Conversation readability preview"]')).toBeNull();
    expect(host.querySelectorAll('select')).toHaveLength(3);
  } finally {
    await act(() => root.unmount());
  }
});
test('off preference remains authoritative with real readability provider', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  function Off() {
    const { apply } = useConversationReadability();
    return createElement('button', { type: 'button', onClick: () => apply({ fontSize: 13.5, density: 'comfortable', motion: 'off' }) }, 'off');
  }
  try {
    await act(() =>
      root.render(wrap(createElement('div', null, createElement(Off), createElement(BackgroundCanvas, { definition: definition('rb-threads') })))),
    );
    await act(() => host.querySelector('button')!.click());
    expect(host.querySelector('[data-background-effect]')).toBeNull();
  } finally {
    await act(() => root.unmount());
  }
});
