import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { useCallback, useEffect, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { trpc, trpcClient } from '@/client/lilka/service';

interface UseTerminalOptions {
  sessionId: string | null;
  onError?: (message: string) => void;
}

/**
 * xterm.js terminal wired to the server over tRPC:
 *   - input  → `terminalRouter.write` mutation (keypresses debited to PTY)
 *   - output ← `terminalRouter.subscribe` SSE subscription (PTY bytes to xterm)
 *
 * The legacy Fastify WebSocket gateway was removed during the tRPC-only
 * refactor; this hook now uses the officially supported transport. The
 * container also takes focus on click so keyboard events reach xterm's
 * hidden textarea when Monaco (or any sibling editor) is on the page.
 */
export function useTerminal({ sessionId, onError }: UseTerminalOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);

  const resizeMutation = trpc.terminalRouter.resize.useMutation({
    onError: (err) => {
      console.warn(`[terminal] resize failed: ${err.message}`);
    },
  });

  const fit = useCallback(() => {
    try {
      fitAddonRef.current?.fit();
    } catch {}
  }, []);

  const focus = useCallback(() => {
    terminalRef.current?.focus();
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: resizeMutation.mutate is stable across renders
  useEffect(() => {
    if (!containerRef.current || !sessionId) return;

    const terminal = new Terminal({
      theme: {
        background: '#11111b',
        foreground: '#cdd6f4',
        cursor: '#f5e0dc',
        selectionBackground: '#585b7066',
      },
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      fontSize: 13,
      cursorBlink: true,
      screenReaderMode: true,
    });

    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.loadAddon(new WebLinksAddon());
    terminal.open(containerRef.current);

    requestAnimationFrame(() => {
      fit();
      terminal.focus();
    });

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;

    const currentSessionId = sessionId;
    const subscription = trpcClient.terminalRouter.subscribe.subscribe(
      { sessionId: currentSessionId },
      {
        onData: (payload) => {
          if (!payload || typeof payload !== 'object') return;
          const data = (payload as { data?: unknown }).data;
          if (typeof data === 'string') terminal.write(data);
        },
        onError: (err) => {
          terminal.write('\r\n\x1b[31m[Terminal connection error]\x1b[0m\r\n');
          if (onError) onError(`Conexão do terminal caiu: ${err?.message ?? 'unknown'}`);
        },
      },
    );

    terminal.onData((data) => {
      trpcClient.terminalRouter.write.mutate({ sessionId: currentSessionId, data }).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[terminal] write failed: ${message}`);
      });
    });

    terminal.onResize(({ cols, rows }) => {
      resizeMutation.mutate({ sessionId: currentSessionId, cols, rows });
    });

    const container = containerRef.current;
    const focusTerminal = () => terminal.focus();
    container?.addEventListener('mousedown', focusTerminal);

    const resizeObserver = new ResizeObserver(() => {
      fit();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      container?.removeEventListener('mousedown', focusTerminal);
      subscription.unsubscribe();
      terminalRef.current = null;
      fitAddonRef.current = null;
      terminal.dispose();
    };
  }, [sessionId, fit]);

  return { containerRef, fit, focus };
}
