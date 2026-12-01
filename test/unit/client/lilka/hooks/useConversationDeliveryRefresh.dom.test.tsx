import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { useConversationDeliveryRefresh } from '@/client/lilka/hooks/useConversationDeliveryRefresh';

it('refreshes only the visible conversation through parent completion until its durable receipt becomes terminal', async () => {
  const browser = new Window();
  Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  const timers = new Map<number, () => void>();
  const intervals: number[] = [];
  let nextTimer = 0;
  browser.setInterval = ((callback: () => void, delay: number) => {
    intervals.push(delay);
    timers.set(++nextTimer, callback);
    return nextTimer;
  }) as typeof browser.setInterval;
  browser.clearInterval = ((id: number) => {
    timers.delete(id);
  }) as typeof browser.clearInterval;
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  const calls: string[] = [];
  function Probe({ active = false, status, visible = true, id = 'root' }: { active?: boolean; status?: string; visible?: boolean; id?: string }) {
    useConversationDeliveryRefresh({
      conversationId: id,
      surfaceActive: visible,
      activeGeneration: active,
      messages: status ? [{ conversationId: 'root', providerMetadata: { subagentDeliveryReceipt: { executionStatus: status } } }] : [],
      refresh: (current) => {
        calls.push(current);
      },
    });
    return null;
  }
  const tick = async () =>
    act(async () => {
      for (const callback of timers.values()) callback();
      await Promise.resolve();
    });
  try {
    await act(async () => root.render(<Probe />));
    expect(timers.size).toBe(0);
    await act(async () => root.render(<Probe active />));
    expect(timers.size).toBe(1);
    await tick();
    expect(calls).toEqual(['root']);
    await act(async () => root.render(<Probe status="processing" />));
    await tick();
    expect(calls).toEqual(['root', 'root']);
    for (const status of ['completed', 'failed', 'cancelled']) {
      await act(async () => root.render(<Probe status={status} />));
      expect(timers.size).toBe(0);
    }
    await act(async () => root.render(<Probe status="processing" visible={false} />));
    expect(timers.size).toBe(0);
    await act(async () => root.render(<Probe status="processing" id="other-chat" />));
    expect(timers.size).toBe(0);
    await act(async () => root.render(<Probe active id="other-chat" />));
    await tick();
    expect(calls.at(-1)).toBe('other-chat');
    expect(intervals.every((interval) => interval === 2_000)).toBe(true);
  } finally {
    await act(async () => root.unmount());
    expect(timers.size).toBe(0);
    browser.happyDOM.abort();
  }
});
