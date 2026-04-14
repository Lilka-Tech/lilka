import { useCallback, useEffect, useState } from 'react';
import { trpc } from '@/client/lilka/service';

interface UseLSPOptions {
  language: string;
  rootPath: string;
}

export function useLSP({ language, rootPath }: UseLSPOptions) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const startMutation = trpc.lspRouter.startSession.useMutation();
  const destroyMutation = trpc.lspRouter.destroySession.useMutation();

  trpc.lspRouter.subscribe.useSubscription(sessionId ?? '', {
    enabled: !!sessionId,
    onData: (message) => {
      console.log('LSP message:', message);
    },
  });

  const connect = useCallback(async () => {
    if (!rootPath) return;
    try {
      const session = await startMutation.mutateAsync({ languageId: language, rootPath });
      setSessionId(session.id);
      setIsConnected(true);
    } catch (error) {
      console.error('Failed to start LSP:', error);
    }
  }, [language, rootPath, startMutation]);

  const disconnect = useCallback(async () => {
    if (!sessionId) return;
    await destroyMutation.mutateAsync(sessionId);
    setSessionId(null);
    setIsConnected(false);
  }, [sessionId, destroyMutation]);

  useEffect(() => {
    connect();
    return () => {
      disconnect();
    };
  }, [rootPath]);

  return { isConnected, sessionId };
}
