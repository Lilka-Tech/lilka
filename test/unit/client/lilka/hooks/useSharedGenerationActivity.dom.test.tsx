import { expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

const browser = new Window();
let hidden = false;
Object.defineProperty(browser.document, 'hidden', {
  get: () => hidden,
  configurable: true,
});
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
});
let active = ['a'];
let requests = 0;
mock.module('@/client/lilka/service', () => ({
  trpcClient: {
    messageRouter: {
      queryActiveConversationGenerations: {
        query: async () => {
          requests++;
          return { conversationIds: active };
        },
      },
    },
  },
}));
const { useSharedGenerationActivity, sharedGenerationActivity } = await import('@/client/lilka/hooks/useSharedGenerationActivity');
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
test('real hook shares requests, suppresses equal renders, pauses hidden and reconciles focus', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  let renders = 0;
  const snapshots: string[][] = [];
  function Probe() {
    const set = useSharedGenerationActivity(['a'], true);
    renders++;
    snapshots.push([...set]);
    return null;
  }
  try {
    await act(async () => {
      root.render(createElement('div', null, createElement(Probe), createElement(Probe)));
      await flush();
    });
    expect(requests).toBe(1);
    expect(snapshots.at(-1)).toEqual(['a']);
    const previous = renders;
    await act(async () => {
      sharedGenerationActivity.refresh();
      await flush();
    });
    expect(requests).toBe(2);
    expect(renders).toBe(previous);
    hidden = true;
    await act(async () => {
      document.dispatchEvent(new browser.Event('visibilitychange'));
      sharedGenerationActivity.hint('a');
      await flush();
    });
    expect(requests).toBe(2);
    active = [];
    hidden = false;
    await act(async () => {
      document.dispatchEvent(new browser.Event('visibilitychange'));
      await flush();
    });
    expect(requests).toBe(3);
    expect(snapshots.at(-1)).toEqual([]);
  } finally {
    await act(() => root.unmount());
  }
});
