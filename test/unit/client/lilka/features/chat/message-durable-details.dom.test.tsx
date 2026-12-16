import { describe, expect, it } from 'bun:test';
import { act, renderWithProviders, type TrpcHandlerMap, useClientDom } from '../../../../../harnesses/client-dom.harness';

describe('MessageDurableDetails', () => {
  const dom = useClientDom({ url: 'http://127.0.0.1/' });

  it('SC13/SC17/SC38 stays lazy, redacts complete small document and requires explicit raw reveal; ranges replace and close releases all owners', async () => {
    const [{ MessageDurableDetails }, { residentPayloadBudget }] = await Promise.all([
      import('@/client/lilka/features/chat/components/MessagesList/MessageDurableDetails'),
      import('@/client/lilka/hooks/resident-payload-budget'),
    ]);

    const secret = 'synthetic-fixture-secret';
    const trpcHandlers: TrpcHandlerMap = {
      'messageRouter.queryConversationMessageDetail': () => ({
        id: 'message-fixture',
        role: 'assistant',
        content: `**Answer** ${secret}`,
        input: JSON.stringify({ token: secret }),
        createdAt: new Date().toISOString(),
      }),
      'messageRouter.queryConversationMessageContentRange': (input: { field: string; offset?: number }) =>
        input.offset
          ? { field: input.field, offset: 18, nextOffset: null, totalCharacters: 36, text: 'RAW_PRIVATE_PART_B', offsetUnit: 'unicode-code-points' }
          : { field: input.field, offset: 0, nextOffset: 18, totalCharacters: 36, text: 'RAW_PRIVATE_PART_A', offsetUnit: 'unicode-code-points' },
    };

    const conversationId = '00000000-0000-4000-8000-000000000001';
    expect(residentPayloadBudget.acquire('fixture-main-chat', conversationId, 6 * 1024 * 1024)).toBe(true);

    try {
      const view = await renderWithProviders(
        <MessageDurableDetails conversationId={conversationId as any} messageId={'00000000-0000-4000-8000-000000000002' as any} originalBytes={1000} />,
        { trpcHandlers },
      );

      expect(view.trpcCalls).toHaveLength(0);

      const details = view.container.querySelector('details')!;
      await act(async () => {
        details.open = true;
        details.dispatchEvent(new (dom.getHandle().window.Event)('toggle') as unknown as Event);
      });

      await view.waitFor(() => {
        expect(view.container.textContent).toContain('Answer');
        expect(view.container.textContent).toContain('[REDACTED]');
      });
      expect(view.trpcCalls.map((call) => call.path)).toEqual(['messageRouter.queryConversationMessageDetail']);
      expect(view.container.textContent).not.toContain(secret);

      await view.click('[data-durable-reveal]');
      await view.waitFor(() => {
        expect(view.container.textContent).toContain('RAW_PRIVATE_PART_A');
      });
      expect(view.trpcCalls.filter((call) => call.path.endsWith('ContentRange'))).toHaveLength(1);

      await view.click('[data-durable-range-next]');
      await view.waitFor(() => {
        expect(view.container.textContent).toContain('RAW_PRIVATE_PART_B');
      });
      expect(view.container.textContent).not.toContain('RAW_PRIVATE_PART_A');

      await act(async () => {
        details.open = false;
        details.dispatchEvent(new (dom.getHandle().window.Event)('toggle') as unknown as Event);
      });
      await view.waitFor(() => {
        expect(view.container.textContent).not.toContain('RAW_PRIVATE_PART_B');
      });
      expect(residentPayloadBudget.inspect().reservedBytes).toBe(6 * 1024 * 1024);

      await view.unmount();
    } finally {
      residentPayloadBudget.release('fixture-main-chat');
    }

    expect(residentPayloadBudget.inspect().owners).toBe(0);
  });
});
