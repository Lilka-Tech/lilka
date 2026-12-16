import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';

const initialBrowser = new Window();
Object.assign(globalThis, { window: initialBrowser, document: initialBrowser.document, navigator: initialBrowser.navigator });
const { createRoot } = await import('react-dom/client');
const { UniversalSelectionCommentLayer } = await import('@/client/lilka/features/chat/components/SelectionComment/UniversalSelectionCommentLayer');
const { publishExternalSelection, clearExternalSelection } = await import('@/client/lilka/features/chat/components/SelectionComment/universalSelectionEvents');
const { publishSideChatTargets, registerSideChatCreateHandler, registerSideChatOpenTabHandler, registerSideChatPanelActivator, unpublishSideChatTargets } =
  await import('@/client/lilka/features/chat/sideChatTargets');
const { WorkBrowserTabWebview } = await import('@/client/lilka/features/projects/views/browser/WorkBrowserTabWebview');

let root: Root;
let container: HTMLDivElement;

function mockRangeRect(range: Range, rect: { left: number; top: number; right: number; bottom: number; width: number; height: number }) {
  const domRect = { ...rect, x: rect.left, y: rect.top, toJSON: () => rect };
  Object.defineProperty(range, 'getBoundingClientRect', { value: () => domRect, configurable: true });
  Object.defineProperty(range, 'getClientRects', { value: () => [domRect], configurable: true });
}

beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    Element: browser.Element,
    HTMLElement: browser.HTMLElement,
    HTMLTextAreaElement: browser.HTMLTextAreaElement,
    HTMLSelectElement: browser.HTMLSelectElement,
    SVGElement: browser.SVGElement,
    Node: browser.Node,
    Range: browser.Range,
    Event: browser.Event,
    CustomEvent: browser.CustomEvent,
    MouseEvent: browser.MouseEvent,
    PointerEvent: browser.PointerEvent ?? browser.MouseEvent,
    KeyboardEvent: browser.KeyboardEvent,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  unpublishSideChatTargets('parent-1');
  registerSideChatPanelActivator(null);
  registerSideChatCreateHandler(null);
  registerSideChatOpenTabHandler(null);
  publishSideChatTargets(null, []);
});

describe('UniversalSelectionCommentLayer', () => {
  it('captures DOM selections inside Line details, opens popover with Main + Side Chat targets, and supports Send now', async () => {
    const events: Array<{
      filePath: string;
      line: number;
      content: string;
      comment: string;
      sourceKind?: string;
      autoSend?: boolean;
      targetConversationId?: string;
    }> = [];
    const onAdd = (event: Event) => {
      events.push((event as CustomEvent).detail);
    };
    window.addEventListener('lilka:work:add-review-to-chat', onAdd);

    publishSideChatTargets('parent-1', [{ id: 'side-1', title: 'QA Side Chat' }], { visible: false });
    registerSideChatPanelActivator(() => undefined);
    registerSideChatOpenTabHandler(async () => undefined, 'parent-1');
    registerSideChatCreateHandler(async () => 'side-new-1', 'parent-1');

    try {
      await act(async () => {
        root.render(
          <>
            <section data-selection-source="Line: Feature Delivery Line" data-selection-source-kind="line">
              <p data-testid="station-desc">Runs Backend Engineer and Frontend Engineer in parallel.</p>
            </section>
            <UniversalSelectionCommentLayer parentConversationId="parent-1" />
          </>,
        );
      });

      const paragraph = container.querySelector('[data-testid="station-desc"]')!;
      const textNode = paragraph.firstChild!;
      const range = document.createRange();
      range.setStart(textNode, 5);
      range.setEnd(textNode, 21);
      mockRangeRect(range, { left: 120, top: 200, right: 260, bottom: 220, width: 140, height: 20 });
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);

      await act(async () => {
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 25));
      });

      const pill = document.querySelector<HTMLButtonElement>('[data-universal-selection-pill="true"]');
      expect(pill).not.toBeNull();
      expect(pill?.textContent).toContain('Comment');

      await act(async () => pill?.click());

      const popover = document.querySelector<HTMLElement>('[data-diff-selection-ui="comment"]');
      expect(popover).not.toBeNull();
      expect(popover?.textContent).toContain('Line: Feature Delivery Line');
      expect(popover?.textContent).toContain('Backend Engineer');

      const select = popover?.querySelector<HTMLSelectElement>('select');
      expect([...(select?.options ?? [])].map((opt) => opt.value)).toEqual(['main', 'side-1', 'new']);

      // Route to Side Chat with immediate Send now.
      await act(async () => {
        if (!select) return;
        select.value = 'side-1';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      const textarea = popover?.querySelector<HTMLTextAreaElement>('textarea');
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, 'Add a retry guard on this station.');
        textarea?.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const sendNowBtn = popover?.querySelector<HTMLButtonElement>('button[aria-label="Send now"]');
      expect(sendNowBtn).not.toBeNull();
      await act(async () => sendNowBtn?.click());

      for (let i = 0; i < 20 && events.length === 0; i += 1) {
        await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      }

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        filePath: 'Line: Feature Delivery Line',
        line: 0,
        content: 'Backend Engineer',
        comment: 'Add a retry guard on this station.',
        sourceKind: 'line',
        autoSend: true,
        targetConversationId: 'side-1',
      });
    } finally {
      window.removeEventListener('lilka:work:add-review-to-chat', onAdd);
    }
  });

  it('ignores selections inside dedicated diff/message owners and editable inputs', async () => {
    await act(async () => {
      root.render(
        <>
          <div data-selection-comment-owner="diff">
            <span data-testid="diff-text">const x = 1;</span>
          </div>
          <div data-message-selection-root>
            <div data-message-selection-segment="body">
              <span data-testid="agent-text">Assistant response</span>
            </div>
          </div>
          <UniversalSelectionCommentLayer parentConversationId="parent-1" />
        </>,
      );
    });

    for (const testId of ['diff-text', 'agent-text']) {
      const node = container.querySelector(`[data-testid="${testId}"]`)!.firstChild!;
      const range = document.createRange();
      range.setStart(node, 0);
      range.setEnd(node, 5);
      mockRangeRect(range, { left: 10, top: 10, right: 60, bottom: 26, width: 50, height: 16 });
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      await act(async () => {
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 25));
      });
      expect(document.querySelector('[data-universal-selection-pill="true"]')).toBeNull();
    }
  });

  it('accepts external selections (Monaco/Terminal/Webview) and routes comments to Main Chat', async () => {
    const events: Array<{ filePath: string; line: number; content: string; comment: string; sourceKind?: string; autoSend?: boolean }> = [];
    const onAdd = (event: Event) => {
      events.push((event as CustomEvent).detail);
    };
    window.addEventListener('lilka:work:add-review-to-chat', onAdd);

    try {
      await act(async () => {
        root.render(<UniversalSelectionCommentLayer parentConversationId="parent-1" />);
      });

      await act(async () => {
        publishExternalSelection({
          id: 'monaco:src/app.ts',
          text: 'export function boot()',
          sourceLabel: 'src/app.ts',
          sourceKind: 'code',
          line: 42,
          rect: { left: 180, top: 140, right: 280, bottom: 160, width: 100, height: 20 },
        });
      });

      const pill = document.querySelector<HTMLButtonElement>('[data-universal-selection-pill="true"]');
      expect(pill).not.toBeNull();
      await act(async () => pill?.click());

      const popover = document.querySelector<HTMLElement>('[data-diff-selection-ui="comment"]');
      expect(popover?.textContent).toContain('src/app.ts:42');

      const textarea = popover?.querySelector<HTMLTextAreaElement>('textarea');
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, 'Make this async.');
        textarea?.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => popover?.querySelector<HTMLButtonElement>('button[aria-label="Add to chat"]')?.click());

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        filePath: 'src/app.ts',
        line: 42,
        content: 'export function boot()',
        comment: 'Make this async.',
        sourceKind: 'code',
        autoSend: false,
      });

      clearExternalSelection('monaco:src/app.ts');
    } finally {
      window.removeEventListener('lilka:work:add-review-to-chat', onAdd);
    }
  });

  it('translates Electron webview guest selection ipc-message coordinates into host selection pills', async () => {
    await act(async () => {
      root.render(
        <>
          <WorkBrowserTabWebview
            projectId="proj-1"
            tabId="tab-docs"
            active
            url="https://docs.example.com/api"
            onUrlChange={() => undefined}
            onTitleChange={() => undefined}
          />
          <UniversalSelectionCommentLayer parentConversationId="parent-1" />
        </>,
      );
    });

    const webview = container.querySelector('webview')!;
    Object.defineProperty(webview, 'getBoundingClientRect', {
      value: () => ({ left: 400, top: 60, right: 1100, bottom: 760, width: 700, height: 700, x: 400, y: 60, toJSON: () => ({}) }),
      configurable: true,
    });

    const ipcEvent = Object.assign(new Event('ipc-message'), {
      channel: 'work-browser-guest-selection',
      args: [
        {
          text: 'Rate limit is 100 req/min',
          rect: { left: 50, top: 80, right: 200, bottom: 100, width: 150, height: 20 },
          url: 'https://docs.example.com/api',
          title: 'API Docs',
        },
      ],
    });
    await act(async () => {
      webview.dispatchEvent(ipcEvent);
    });

    const pill = document.querySelector<HTMLButtonElement>('[data-universal-selection-pill="true"]');
    expect(pill).not.toBeNull();
    // Guest left=50 + host left=400 -> pill centered inside [400, 1100].
    expect(Number.parseFloat(pill!.style.left)).toBeGreaterThanOrEqual(400);

    await act(async () => pill?.click());
    const popover = document.querySelector<HTMLElement>('[data-diff-selection-ui="comment"]');
    expect(popover?.textContent).toContain('API Docs (https://docs.example.com/api)');
    expect(popover?.textContent).toContain('Rate limit is 100 req/min');
  });
});
