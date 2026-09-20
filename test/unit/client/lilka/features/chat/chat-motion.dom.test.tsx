import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { ReactNode } from 'react';
import { act } from 'react';

// Derived from spec RBUI-07/08/09/10 + T14 Done-when:
// - the chat composer keeps the same structure/props: send fires on click, and
//   is disabled (no fire) when there is no message and no attachments;
// - the send control carries a token-driven press micro-interaction when motion
//   is allowed (data-motion=press) and drops it under prefers-reduced-motion
//   (data-motion=static), without changing behavior or aria.

function installDom() {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return window;
}

function stubMatchMedia(matches: boolean) {
  const mql = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (window as unknown as { matchMedia: (q: string) => typeof mql }).matchMedia = () => mql;
}

afterEach(() => {
  const w = globalThis.window as unknown as {
    happyDOM?: { abort: () => void };
  };
  w.happyDOM?.abort();
});

async function render(node: ReactNode) {
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(node));
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

function sendButton(container: HTMLElement): HTMLButtonElement {
  return container.querySelector('[data-motion][aria-keyshortcuts="Enter"]') as HTMLButtonElement;
}

it('fires onSend on click when a message is present and applies the press micro-interaction', async () => {
  installDom();
  stubMatchMedia(false);
  const { ChatInput } = await import('@/client/lilka/components/molecules/ChatInput/ChatInput');
  let sent = 0;
  const view = await render(<ChatInput value="hello" onChange={() => {}} onSend={() => (sent += 1)} attachments={[]} onRemoveAttachment={() => {}} />);
  const btn = sendButton(view.container);
  expect(btn.getAttribute('data-motion')).toBe('press');
  expect(btn.disabled).toBe(false);
  await act(async () => btn.click());
  expect(sent).toBe(1);
  await view.unmount();
});

it('drops the press micro-interaction under reduced-motion while keeping send working', async () => {
  installDom();
  stubMatchMedia(true);
  const { ChatInput } = await import('@/client/lilka/components/molecules/ChatInput/ChatInput');
  let sent = 0;
  const view = await render(<ChatInput value="hi" onChange={() => {}} onSend={() => (sent += 1)} attachments={[]} onRemoveAttachment={() => {}} />);
  const btn = sendButton(view.container);
  expect(btn.getAttribute('data-motion')).toBe('static');
  await act(async () => btn.click());
  expect(sent).toBe(1);
  await view.unmount();
});

it('keeps the send control disabled and does not fire when empty', async () => {
  installDom();
  stubMatchMedia(false);
  const { ChatInput } = await import('@/client/lilka/components/molecules/ChatInput/ChatInput');
  let sent = 0;
  const view = await render(<ChatInput value="" onChange={() => {}} onSend={() => (sent += 1)} attachments={[]} onRemoveAttachment={() => {}} />);
  const btn = sendButton(view.container);
  expect(btn.disabled).toBe(true);
  await act(async () => btn.click());
  expect(sent).toBe(0);
  await view.unmount();
});
