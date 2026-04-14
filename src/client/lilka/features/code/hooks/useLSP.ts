import { useEffect, useState } from 'react';

interface UseLSPOptions {
  language: string;
  rootPath: string;
}

/**
 * Placeholder LSP hook. The server-side `lspRouter` has not been implemented yet,
 * so this hook returns a disconnected state. When the router lands, re-introduce
 * the tRPC wiring (startSession / destroySession / subscribe) here.
 */
export function useLSP(_options: UseLSPOptions) {
  const [sessionId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    setIsConnected(false);
  }, []);

  return { isConnected, sessionId };
}
