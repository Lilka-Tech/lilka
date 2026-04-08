import { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import { trpc } from '@/client/shared/service';

interface UseTerminalOptions {
  sessionId: string | null;
}

export function useTerminal({ sessionId }: UseTerminalOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);

  const writeMutation = trpc.terminalRouter.write.useMutation();
  const resizeMutation = trpc.terminalRouter.resize.useMutation();

  trpc.terminalRouter.subscribe.useSubscription(sessionId ?? '', {
    enabled: !!sessionId,
    onData: (data) => { terminalRef.current?.write(data.data); },
  });

  useEffect(() => {
    if (!containerRef.current || !sessionId) return;

    const terminal = new Terminal({
      theme: { background: '#11111b', foreground: '#cdd6f4', cursor: '#f5e0dc', selectionBackground: '#585b7066' },
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      fontSize: 13,
      cursorBlink: true,
    });

    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.loadAddon(new WebLinksAddon());
    terminal.open(containerRef.current);
    fitAddon.fit();

    terminal.onData((data) => { writeMutation.mutate({ sessionId, data }); });
    terminal.onResize(({ cols, rows }) => { resizeMutation.mutate({ sessionId, cols, rows }); });

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;

    const resizeObserver = new ResizeObserver(() => { fitAddon.fit(); });
    resizeObserver.observe(containerRef.current);

    return () => { resizeObserver.disconnect(); terminal.dispose(); };
  }, [sessionId]);

  return { containerRef };
}
