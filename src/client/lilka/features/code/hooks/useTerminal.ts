import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { useEffect, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { trpc, trpcClient } from '@/client/lilka/service';

interface UseTerminalOptions {
  sessionId: string | null;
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
export function useTerminal({ sessionId }: UseTerminalOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);

  const resizeMutation = trpc.terminalRouter.resize.useMutation();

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
    });

    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.loadAddon(new WebLinksAddon());
    terminal.open(containerRef.current);

    // Initial fit after mount so xterm reports accurate cols/rows to the PTY.
    requestAnimationFrame(() => {
      try {
        fitAddon.fit();
      } catch {
        // Terminal may be disposed mid-frame on fast remounts
      }
      // Grab focus immediately so the user can start typing without an extra click.
      terminal.focus();
    });

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;

    // --- Output: subscribe to PTY data stream via tRPC SSE subscription ---
    const currentSessionId = sessionId;
    const subscription = trpcClient.terminalRouter.subscribe.subscribe(
      { sessionId: currentSessionId },
      {
        onData: (payload) => {
          if (!payload || typeof payload !== 'object') return;
          const data = (payload as { data?: unknown }).data;
          if (typeof data === 'string') terminal.write(data);
        },
        onError: () => {
          terminal.write('\r\n\x1b[31m[Terminal connection error]\x1b[0m\r\n');
        },
      },
    );

    // --- Input: pipe keypresses to the PTY via tRPC mutation ---
    terminal.onData((data) => {
      trpcClient.terminalRouter.write.mutate({ sessionId: currentSessionId, data }).catch(() => {
        // Swallow transient errors; the subscription will surface fatal ones.
      });
    });

    terminal.onResize(({ cols, rows }) => {
      resizeMutation.mutate({ sessionId: currentSessionId, cols, rows });
    });

    // Keep xterm's hidden textarea focused whenever the user clicks the pane.
    // Without this, clicks on sibling editors (Monaco) steal focus and
    // subsequent keypresses never reach the terminal.
    const container = containerRef.current;
    const focusTerminal = () => terminal.focus();
    container?.addEventListener('mousedown', focusTerminal);

    const resizeObserver = new ResizeObserver(() => {
      try {
        fitAddon.fit();
      } catch {
        // Terminal may be disposed during resize
      }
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
  }, [sessionId]);

  return { containerRef };
}
