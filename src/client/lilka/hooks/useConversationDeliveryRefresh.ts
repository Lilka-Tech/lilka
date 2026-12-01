import { useEffect, useRef } from 'react';

type ReceiptMessage = { conversationId?: string | null; providerMetadata?: Record<string, unknown> | null };

/** Source receipts can settle after the parent generation has already finished. */
export function useConversationDeliveryRefresh({
  conversationId,
  surfaceActive,
  activeGeneration,
  messages,
  refresh,
}: {
  conversationId: string;
  surfaceActive: boolean;
  activeGeneration: boolean;
  messages?: ReceiptMessage[];
  refresh: (id: string) => unknown;
}) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const processing =
    messages?.some((message) => {
      if (message.conversationId && message.conversationId !== conversationId) return false;
      const receipt = message.providerMetadata?.subagentDeliveryReceipt;
      return receipt && typeof receipt === 'object' && (receipt as { executionStatus?: unknown }).executionStatus === 'processing';
    }) ?? false;
  const enabled = surfaceActive && (activeGeneration || processing);
  useEffect(() => {
    if (!enabled) return;
    let inFlight = false;
    const timer = window.setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      void Promise.resolve()
        .then(() => refreshRef.current(conversationId))
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [conversationId, enabled]);
}
