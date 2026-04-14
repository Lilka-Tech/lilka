import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { useEffect, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { config } from '@/client/lilka/config';
import { trpc } from '@/client/lilka/service';

function getTerminalWsUrl(sessionId: string): string {
  const httpUrl = config.trpcUrl; // e.g. http://localhost:3000/trpc
  const base = httpUrl.replace(/\/trpc$/, '');
  const wsBase = base.replace(/^http/, 'ws');
  return `${wsBase}/terminal/ws/${sessionId}`;
}

interface UseTerminalOptions {
  sessionId: string | null;
}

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

    // Delay initial fit to ensure container has dimensions
    requestAnimationFrame(() => {
      fitAddon.fit();
    });

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;

    // WebSocket connection for bidirectional terminal data
    const wsUrl = getTerminalWsUrl(sessionId);
    const ws = new WebSocket(wsUrl);

    ws.onmessage = (event) => {
      terminal.write(typeof event.data === 'string' ? event.data : '');
    };

    ws.onerror = () => {
      terminal.write('\r\n\x1b[31m[Terminal connection error]\x1b[0m\r\n');
    };

    ws.onclose = () => {
      terminal.write('\r\n\x1b[33m[Terminal disconnected]\x1b[0m\r\n');
    };

    // Terminal input -> WebSocket -> PTY
    terminal.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    });

    const currentSessionId = sessionId;
    terminal.onResize(({ cols, rows }) => {
      resizeMutation.mutate({ sessionId: currentSessionId, cols, rows });
    });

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
      ws.close();
      terminalRef.current = null;
      fitAddonRef.current = null;
      terminal.dispose();
    };
  }, [sessionId]);

  return { containerRef };
}
