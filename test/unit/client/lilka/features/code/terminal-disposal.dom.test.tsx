import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('cancels initial fitting and ignores late stream callbacks after unmount', async () => {
  const browser = new Window();
  const frames = new Map<number, FrameRequestCallback>();
  let sequence = 0,
    disposed = false,
    lateCalls = 0,
    unsubscribed = false;
  let stream: { onData: (p: unknown) => void; onError: () => void };
  const requestFrame = (callback: FrameRequestCallback) => {
    frames.set(++sequence, callback);
    return sequence;
  };
  Object.assign(globalThis, {
    window: browser,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: requestFrame,
    cancelAnimationFrame: (id: number) => frames.delete(id),
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  });
  mock.module('@xterm/xterm', () => ({
    Terminal: class {
      options = {};
      loadAddon() {}
      open() {}
      attachCustomKeyEventHandler() {}
      onData() {
        return { dispose() {} };
      }
      onResize() {
        return { dispose() {} };
      }
      focus() {
        if (disposed) lateCalls++;
      }
      write() {
        if (disposed) lateCalls++;
      }
      dispose() {
        disposed = true;
      }
    },
  }));
  mock.module('@xterm/addon-fit', () => ({
    FitAddon: class {
      fit() {
        if (disposed) lateCalls++;
      }
    },
  }));
  mock.module('@/client/lilka/contexts/ThemeContext', () => ({
    useTheme: () => ({ effectiveTheme: 'dark', colorTheme: null }),
  }));
  mock.module('@/client/lilka/service', () => ({
    trpcClient: {
      terminalRouter: {
        subscribe: {
          subscribe: (_input: unknown, callbacks: typeof stream) => {
            stream = callbacks;
            return {
              unsubscribe() {
                unsubscribed = true;
              },
            };
          },
        },
        write: { mutate: async () => {} },
        resize: { mutate: async () => {} },
      },
    },
  }));
  const { TerminalView } = await import('@/client/lilka/features/code/components/organisms/TerminalView/TerminalView');
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<TerminalView sessionId="fixture" active />));
    const pending = [...frames.values()];
    expect(pending.length).toBeGreaterThan(0);
    await act(async () => root.unmount());
    await new Promise((resolve) => setTimeout(resolve, 1));
    expect(disposed).toBe(true);
    expect(frames.size).toBe(0);
    expect(unsubscribed).toBe(true);
    // Simulate a callback already dequeued before cancellation and a buffered transport delivery.
    for (const callback of pending) callback(0);
    stream!.onData({ data: 'late' });
    stream!.onError();
    expect(lateCalls).toBe(0);
  } finally {
    container.remove();
    mock.restore();
    await browser.happyDOM.close();
  }
});
