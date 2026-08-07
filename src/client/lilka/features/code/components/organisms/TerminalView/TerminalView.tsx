import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { type CSSProperties, useEffect, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { trpc } from '@/client/lilka/service';

export interface TerminalViewProps {
  sessionId: string;
  /** When true, the terminal is visible and should attach/fit. */
  active: boolean;
  /** Callback when the terminal process exits (subscription ends). */
  onExited?: () => void;
}

const containerStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  overflow: 'hidden',
  background: 'var(--lk-bg)',
};

function getTerminalTheme(): Record<string, string> {
  const style = getComputedStyle(document.documentElement);
  const get = (prop: string, fallback: string) => style.getPropertyValue(prop).trim() || fallback;
  return {
    background: get('--lk-bg', '#1e1e1e'),
    foreground: get('--lk-fg', '#d4d4d4'),
    cursor: get('--lk-accent', '#569cd6'),
    cursorAccent: get('--lk-bg', '#1e1e1e'),
    selectionBackground: get('--lk-selection', '#264f78'),
  };
}

/**
 * TerminalView — renders an xterm.js terminal connected to a backend PTY session
 * via tRPC subscription (output) and mutations (input/resize).
 */
export function TerminalView({ sessionId, active, onExited }: TerminalViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const writeMutate = trpc.terminalRouter.write.useMutation();
  const resizeMutate = trpc.terminalRouter.resize.useMutation();
  const lastSizeRef = useRef<{ cols: number; rows: number }>({ cols: 80, rows: 24 });
  const exitedRef = useRef(false);

  // Initialize terminal instance once
  useEffect(() => {
    const theme = getTerminalTheme();
    const terminal = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'var(--lk-ff-mono, "JetBrains Mono", "Fira Code", monospace)',
      lineHeight: 1.35,
      scrollback: 5000,
      theme,
      allowProposedApi: true,
    });

    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;

    return () => {
      terminal.dispose();
      terminalRef.current = null;
      fitAddonRef.current = null;
    };
  }, []);

  // Attach terminal to DOM when active
  useEffect(() => {
    const terminal = terminalRef.current;
    const fitAddon = fitAddonRef.current;
    const container = containerRef.current;
    if (!terminal || !fitAddon || !container || !active) return;

    // Only open if not already attached
    if (!terminal.element) {
      terminal.open(container);
    }

    // Fit after attach (next frame to ensure DOM dimensions are available)
    const frameId = requestAnimationFrame(() => {
      try {
        fitAddon.fit();
      } catch {
        /* container may not have dimensions yet */
      }
    });

    return () => cancelAnimationFrame(frameId);
  }, [active]);

  // Handle keyboard input → write to PTY
  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal) return;

    const disposable = terminal.onData((data) => {
      if (exitedRef.current) return;
      writeMutate.mutate({ sessionId, data });
    });

    return () => disposable.dispose();
  }, [sessionId, writeMutate]);

  // Handle resize → report to server
  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal) return;

    const disposable = terminal.onResize(({ cols, rows }) => {
      if (exitedRef.current) return;
      if (cols === lastSizeRef.current.cols && rows === lastSizeRef.current.rows) return;
      lastSizeRef.current = { cols, rows };
      resizeMutate.mutate({ sessionId, cols, rows });
    });

    return () => disposable.dispose();
  }, [sessionId, resizeMutate]);

  // Subscribe to terminal output
  trpc.terminalRouter.subscribe.useSubscription(
    { sessionId },
    {
      enabled: !!sessionId,
      onData: (event: unknown) => {
        const terminal = terminalRef.current;
        if (!terminal) return;
        const payload = event as { data?: string } | null;
        if (payload?.data) terminal.write(payload.data);
      },
      onError: () => {
        exitedRef.current = true;
        const terminal = terminalRef.current;
        if (terminal) {
          terminal.write('\r\n\x1b[90m[processo encerrado]\x1b[0m\r\n');
        }
        onExited?.();
      },
    },
  );

  // Window resize → refit terminal
  useEffect(() => {
    if (!active) return;
    const handleResize = () => {
      const fitAddon = fitAddonRef.current;
      if (!fitAddon) return;
      try {
        fitAddon.fit();
      } catch {
        /* ignore */
      }
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [active]);

  // Re-fit when becoming active (e.g. switching from another tab)
  useEffect(() => {
    if (!active) return;
    const timeoutId = window.setTimeout(() => {
      const fitAddon = fitAddonRef.current;
      if (!fitAddon) return;
      try {
        fitAddon.fit();
      } catch {
        /* ignore */
      }
    }, 50);
    return () => window.clearTimeout(timeoutId);
  }, [active]);

  // Focus terminal when active
  useEffect(() => {
    if (!active) return;
    const timeoutId = window.setTimeout(() => {
      terminalRef.current?.focus();
    }, 80);
    return () => window.clearTimeout(timeoutId);
  }, [active]);

  return <div ref={containerRef} style={{ ...containerStyle, display: active ? 'flex' : 'none' }} />;
}
