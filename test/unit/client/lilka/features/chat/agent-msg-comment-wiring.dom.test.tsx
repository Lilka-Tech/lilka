import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

let AgentMsg: any;
let MessageCommentContext: any;
let MessageSelectableSegment: any;
let MessageSelectionLayer: any;
let root: Root;
let container: HTMLDivElement;

describe('AgentMsg comment wrapper wiring', () => {
  beforeEach(async () => {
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
    ({ AgentMsg, MessageCommentContext } = await import('@/client/lilka/components/molecules/AgentMsg'));
    ({ MessageSelectableSegment, MessageSelectionLayer } = await import('@/client/lilka/features/chat/components/MessagesList/MessageSelectionLayer'));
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
        <MessageSelectionLayer conversationId="c1" parentConversationId="c1" messageId="m1">
          <MessageCommentContext.Provider
            value={({ source, children, segmentKey }) => (
              <MessageSelectableSegment source={source} segmentKey={segmentKey}>
                {children}
              </MessageSelectableSegment>
            )}
          >
            <AgentMsg agentName="Scout" agentColor="#123456" agentAvatar="S" body={'Hello **world** from the agent.'} hideIdentity />
          </MessageCommentContext.Provider>
        </MessageSelectionLayer>,
      ),
    );
    // The response text is rendered and wrapped by the selection layer.
    expect(container.querySelector('[data-message-selection-root]')).not.toBeNull();
    expect(container.textContent).toContain('Hello');
    expect(container.textContent).toContain('world');
  });

  it('wraps foreground tool headers and payloads in the selection layer', async () => {
    await act(async () =>
      root.render(
        <MessageSelectionLayer conversationId="c1" parentConversationId="c1" messageId="m1">
          <MessageCommentContext.Provider
            value={({ source, children, segmentKey }) => (
              <MessageSelectableSegment source={source} segmentKey={segmentKey}>
                {children}
              </MessageSelectableSegment>
            )}
          >
            <AgentMsg
              agentName="Scout"
              agentColor="#123456"
              agentAvatar="S"
              body=""
              hideIdentity
              awaitingUserPrompt
              awaitingToolCallId="t1"
              parts={[
                {
                  type: 'tool-call',
                  toolCall: { id: 't1', name: 'shell', input: '{"cmd":"ls -la"}', out: '{"files":[]}' },
                },
              ]}
            />
          </MessageCommentContext.Provider>
        </MessageSelectionLayer>,
      ),
    );

    expect(container.querySelectorAll('[data-message-selection-root]').length).toBe(1);
    expect(container.textContent).toContain('Run Shell');
    const header = container.querySelector('[data-tool-call-id="t1"] > button') as HTMLElement;
    await act(async () => header.click());
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).toContain('ls -la');
    expect(container.textContent).toContain('files');
  });

  it('does not wrap when no comment context is provided', async () => {
    await act(async () => root.render(<AgentMsg agentName="Scout" agentColor="#123456" agentAvatar="S" body={'Plain response.'} hideIdentity />));
    expect(container.querySelector('[data-message-selection-root]')).toBeNull();
    expect(container.textContent).toContain('Plain response');
  });
});
