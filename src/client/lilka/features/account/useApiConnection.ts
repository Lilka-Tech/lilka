import { useCallback, useEffect, useState } from 'react';
import {
  readMockApiConnection,
  saveMockApiConnection,
  tokenPreview,
  type MockApiConnection,
} from '@/client/lilka/features/account/account-session';

export function useApiConnection() {
  const [connection, setConnection] = useState<MockApiConnection | null>(() => readMockApiConnection());

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === 'lilka:mock-api-connection') {
        setConnection(readMockApiConnection());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const connect = useCallback((endpoint: string, token: string) => {
    const next: MockApiConnection = {
      connected: true,
      endpoint: endpoint.trim(),
      tokenPreview: tokenPreview(token),
      connectedAt: new Date().toISOString(),
    };
    saveMockApiConnection(next);
    setConnection(next);
  }, []);

  const disconnect = useCallback(() => {
    saveMockApiConnection(null);
    setConnection(null);
  }, []);

  return {
    connection,
    isConnected: Boolean(connection?.connected),
    connect,
    disconnect,
  };
}
