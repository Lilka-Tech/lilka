import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('preserves reading during streaming, exposes new content and resets only on conversation change', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { useAutoScroll } = await import('@/client/lilka/hooks/useAutoScroll');
  let state: ReturnType<typeof useAutoScroll>;
  function Reader({ tick, conversation }: { tick: number; conversation: string }) {
    state = useAutoScroll([tick], conversation);
    return (
      <section ref={state.containerRef}>
        <div>Messages</div>
      </section>
    );
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Reader tick={0} conversation="A" />));
    const scroller = container.querySelector('section')!;
    Object.defineProperties(scroller, { scrollHeight: { value: 2000, configurable: true }, clientHeight: { value: 400 } });
    await act(async () => state!.scrollToBottom());
    await act(async () => {
      scroller.scrollTop = 500;
      scroller.dispatchEvent(new window.Event('scroll'));
    });
    await act(async () => root.render(<Reader tick={1} conversation="A" />));
    expect(scroller.scrollTop).toBe(500);
    expect(state!.isUserAtTop).toBe(true);
    expect(state!.hasNewContent).toBe(true);
    await act(async () => state!.scrollToBottom());
    expect(scroller.scrollTop).toBe(2000);
    expect(state!.hasNewContent).toBe(false);
    await act(async () => {
      scroller.scrollTop = 100;
      scroller.dispatchEvent(new window.Event('scroll'));
    });
    await act(async () => root.render(<Reader tick={1} conversation="B" />));
    expect(scroller.scrollTop).toBe(2000);
    expect(state!.isUserAtTop).toBe(false);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
