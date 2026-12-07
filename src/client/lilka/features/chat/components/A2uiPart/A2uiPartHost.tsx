import { injectStyles } from '@a2ui/react/styles';
import type { ReactCatalogComponent } from '@a2ui/react/v0_9';
import { A2uiSurface } from '@a2ui/react/v0_9';
import type { ActionPayload } from '@a2ui/web_core/state';
import { MessageProcessor } from '@a2ui/web_core/v0_9';
import { basicCatalog } from '@a2ui/web_core/v0_9/basic_catalog';
import { useCallback, useEffect, useMemo } from 'react';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type A2uiPartHostProps = {
  messages: Record<string, unknown>[];
  conversationId?: string;
  agentId?: string;
  onUserMessage?: (text: string) => void;
};

export function A2uiPartHost({ messages, conversationId, agentId, onUserMessage }: A2uiPartHostProps) {
  const submitAction = trpc.messageRouter.submitA2uiAction.useMutation();

  useEffect(() => {
    injectStyles();
  }, []);

  const actionHandler = useCallback(
    async (action: ActionPayload) => {
      if (!conversationId || !agentId) return;
      try {
        const result = await submitAction.mutateAsync({
          conversationId,
          agentId,
          surfaceId: action.surfaceId,
          payload: action as unknown as Record<string, unknown>,
        });
        if (result.outcome === 'user_message' && result.userMessage) {
          onUserMessage?.(result.userMessage);
        }
      } catch {
        // Authorization failures are surfaced via standard tRPC error handling.
      }
    },
    [agentId, conversationId, onUserMessage, submitAction],
  );

  const messagesKey = useMemo(() => JSON.stringify(messages), [messages]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-process only when the serialized messages change; raw `messages` identity churns on every render
  const surfaces = useMemo(() => {
    if (messages.length === 0) return [];
    const processor = new MessageProcessor<ReactCatalogComponent>([basicCatalog], actionHandler);
    processor.processMessages(messages);
    return Array.from(processor.model.surfacesMap.values());
  }, [actionHandler, messagesKey]);

  if (messages.length === 0) return null;

  return (
    <Stack
      as="section"
      className="a2ui-lilka-host"
      gap={12}
      style={{
        marginTop: 8,
        marginBottom: 8,
        minWidth: 0,
        maxWidth: '100%',
      }}
      aria-label={uiText('chat.a2ui.surfaceRegion')}
    >
      {surfaces.length === 0 ? (
        <Text as="span" size={12} tone="muted">{uiText('chat.a2ui.building')}</Text>
      ) : (
        surfaces.map((surface) => (
          <div key={surface.id} className="a2ui-surface a2ui-lilka-surface">
            <A2uiSurface surface={surface} />
          </div>
        ))
      )}
    </Stack>
  );
}
