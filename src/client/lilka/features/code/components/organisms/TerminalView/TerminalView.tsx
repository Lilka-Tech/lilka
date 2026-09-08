import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { type CSSProperties, useEffect, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { trpcClient } from '@/client/lilka/service';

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
 * TerminalView — xterm.js wired to the Lilka PTY over tRPC:
 *   input  → terminalRouter.write
 *   output ← terminalRouter.subscribe (SSE via trpcClient.subscribe)
 */
export function TerminalView({ sessionId, active, onExited }: TerminalViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !sessionId) return;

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
    terminal.open(container);

    const fitTerminal = () => {
      if (!activeRef.current) return;
      try {
        fitAddon.fit();
      } catch {
        /* container may not have dimensions yet */
      }
    };

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;

    requestAnimationFrame(() => {
      fitTerminal();
      if (activeRef.current) terminal.focus();
    });

    const subscription = trpcClient.terminalRouter.subscribe.subscribe(
      { sessionId },
      {
        onData: (payload) => {
          if (!payload || typeof payload !== 'object') return;
          const data = (payload as { data?: unknown }).data;
          if (typeof data === 'string') terminal.write(data);
        },
        onError: () => {
          terminal.write('\r\n\x1b[90m[processo encerrado]\x1b[0m\r\n');
          onExited?.();
        },
      },
    );

    const dataDisposable = terminal.onData((data) => {
      void trpcClient.terminalRouter.write.mutate({ sessionId, data }).catch((error) => {
        console.warn('[terminal] write failed:', error instanceof Error ? error.message : String(error));
      });
    });

    const resizeDisposable = terminal.onResize(({ cols, rows }) => {
      void trpcClient.terminalRouter.resize.mutate({ sessionId, cols, rows }).catch(() => undefined);
    });

    const focusTerminal = () => terminal.focus();
    container.addEventListener('mousedown', focusTerminal);

    const resizeObserver = new ResizeObserver(() => fitTerminal());
    resizeObserver.observe(container);

    const handleWindowResize = () => fitTerminal();
    window.addEventListener('resize', handleWindowResize);

    return () => {
      window.removeEventListener('resize', handleWindowResize);
      resizeObserver.disconnect();
      container.removeEventListener('mousedown', focusTerminal);
      dataDisposable.dispose();
      resizeDisposable.dispose();
      subscription.unsubscribe();
      terminal.dispose();
      terminalRef.current = null;
      fitAddonRef.current = null;
    };
  }, [onExited, sessionId]);

  useEffect(() => {
    if (!active) return;
    const frameId = requestAnimationFrame(() => {
      try {
        fitAddonRef.current?.fit();
      } catch {
        /* ignore */
      }
      terminalRef.current?.focus();
    });
    return () => cancelAnimationFrame(frameId);
  }, [active]);

  return (
    <div
      ref={containerRef}
      style={{
        ...containerStyle,
        display: 'flex',
        visibility: active ? 'visible' : 'hidden',
        position: active ? 'relative' : 'absolute',
        inset: active ? undefined : 0,
        pointerEvents: active ? 'auto' : 'none',
      }}
    />
  );
}
