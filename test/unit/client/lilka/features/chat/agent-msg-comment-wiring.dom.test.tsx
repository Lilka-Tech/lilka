import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AgentMsg, MessageCommentContext } from '@/client/lilka/components/molecules/AgentMsg';
import { MessageSelectionLayer } from '@/client/lilka/features/chat/components/MessagesList/MessageSelectionLayer';

let root: Root;
let container: HTMLDivElement;

describe('AgentMsg comment wrapper wiring', () => {
  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      HTMLTextAreaElement: browser.HTMLTextAreaElement,
      Node: browser.Node,
      NodeFilter: browser.NodeFilter,
      Event: browser.Event,
      MouseEvent: browser.MouseEvent,
      KeyboardEvent: browser.KeyboardEvent,
      CustomEvent: browser.CustomEvent,
      navigator: browser.navigator,
      getComputedStyle: browser.getComputedStyle.bind(browser),
      requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
      cancelAnimationFrame: (id: number) => clearTimeout(id),
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('wraps a finalized response in the selection layer via context', async () => {
    await act(async () =>
      root.render(
        <MessageCommentContext.Provider
          value={({ source, children }) => (
            <MessageSelectionLayer source={source} conversationId="c1" messageId="m1">
              {children}
            </MessageSelectionLayer>
          )}
        >
          <AgentMsg agentName="Scout" agentColor="#123456" agentAvatar="S" body={'Hello **world** from the agent.'} hideIdentity />
        </MessageCommentContext.Provider>,
      ),
    );
    // The response text is rendered and wrapped by the selection layer.
    expect(container.querySelector('[data-message-selection-root]')).not.toBeNull();
    expect(container.textContent).toContain('Hello');
    expect(container.textContent).toContain('world');
  });

  it('does not wrap when no comment context is provided', async () => {
    await act(async () => root.render(<AgentMsg agentName="Scout" agentColor="#123456" agentAvatar="S" body={'Plain response.'} hideIdentity />));
    expect(container.querySelector('[data-message-selection-root]')).toBeNull();
    expect(container.textContent).toContain('Plain response');
  });
});
