import { afterAll, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const browser = new Window();
const keys = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const originals = new Map(keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
const requests: Array<(value: boolean) => void> = [];
let sourceReads = 0;
mock.module('@/client/lilka/lib/electron', () => ({
  isElectron: () => true,
  hasScreenAccess: () => new Promise<boolean>((resolve) => requests.push(resolve)),
  getDesktopSources: async () => {
    sourceReads++;
    return [{ id: 'qa', name: 'QA' }];
  },
}));
const { createRoot } = await import('react-dom/client');
const { useDesktopSources } = await import('@/client/lilka/features/projects/hooks/useDesktopSources');
afterAll(() => {
  for (const key of keys) {
    const descriptor = originals.get(key);
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  browser.happyDOM.abort();
});
it('ignores stale permission reads after retry and never enumerates sources after a newer denial', async () => {
  const container = browser.document.createElement('div');
  browser.document.body.append(container);
  const root = createRoot(container);
  let current!: ReturnType<typeof useDesktopSources>;
  function Probe() {
    current = useDesktopSources();
    return <span>{current.hasAccess ? 'access' : 'denied'}</span>;
  }
  try {
    await act(async () => root.render(<Probe />));
    let retry!: Promise<void>;
    await act(async () => {
      retry = current.refresh();
    });
    await act(async () => {
      requests[1]!(false);
      await retry;
    });
    await act(async () => {
      requests[0]!(true);
      await Promise.resolve();
    });
    expect(current.hasAccess).toBe(false);
    expect(current.sources).toEqual([]);
    expect(sourceReads).toBe(0);
    expect(current.loading).toBe(false);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
