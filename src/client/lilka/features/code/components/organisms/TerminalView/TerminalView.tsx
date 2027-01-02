import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { useEffect, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import { cssColorToHex } from '@/client/lilka/features/appearance/backgrounds/resolveBackgroundColor';
import { clearExternalSelection, publishExternalSelection } from '@/client/lilka/features/chat/components/SelectionComment/universalSelectionEvents';
import { trpcClient } from '@/client/lilka/service';
import styles from './TerminalView.module.css';
import { createTerminalInputQueue } from './terminal-input-queue';

export interface TerminalViewProps {
  sessionId: string;
  /** Optional display label used when annotating text selected from this terminal. */
  label?: string;
  /** When true, the terminal is visible and should attach/fit. */
  active: boolean;
  /** Callback when the terminal process exits (subscription ends). */
  onExited?: () => void;
}

function readTokenColor(varName: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  return cssColorToHex(`var(${varName})`, fallback);
}

function getTerminalTheme(): Record<string, string> {
  return {
    background: '#00000000',
    foreground: readTokenColor('--lk-fg', '#f2f2f2'),
    cursor: readTokenColor('--lk-accent', '#cbd500'),
    cursorAccent: readTokenColor('--lk-bg-solid', '#000000'),
    selectionBackground: readTokenColor('--lk-accent-soft', '#1b1d00'),
    black: readTokenColor('--lk-fg-3', '#8a8a8a'),
    red: readTokenColor('--lk-err', '#e05252'),
    green: readTokenColor('--lk-ok', '#5fb372'),
    yellow: readTokenColor('--lk-run', '#cbd500'),
    blue: readTokenColor('--lk-info', '#a3b899'),
    magenta: readTokenColor('--lk-accent-2', '#d9e226'),
    cyan: readTokenColor('--lk-info', '#a3b899'),
    white: readTokenColor('--lk-fg', '#f2f2f2'),
    brightBlack: readTokenColor('--lk-fg-4', '#666666'),
    brightRed: readTokenColor('--lk-err', '#e05252'),
    brightGreen: readTokenColor('--lk-ok', '#5fb372'),
    brightYellow: readTokenColor('--lk-run', '#cbd500'),
    brightBlue: readTokenColor('--lk-info', '#a3b899'),
    brightMagenta: readTokenColor('--lk-accent', '#cbd500'),
    brightCyan: readTokenColor('--lk-info', '#a3b899'),
    brightWhite: readTokenColor('--lk-fg', '#f2f2f2'),
  };
}

/**
 * TerminalView — xterm.js wired to the Lilka PTY over tRPC:
 *   input  → terminalRouter.write
 *   output ← terminalRouter.subscribe (SSE via trpcClient.subscribe)
 */
export function TerminalView({ sessionId, label, active, onExited }: TerminalViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const labelRef = useRef(label);
  labelRef.current = label;
  const { effectiveTheme, colorTheme } = useTheme();
  const themeKey = `${effectiveTheme}:${colorTheme?.id ?? 'builtin'}`;

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !sessionId) return;

    let disposed = false;
    const theme = getTerminalTheme();
    const terminal = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: '"DM Mono", ui-monospace, monospace',
      lineHeight: 1.35,
      scrollback: 5000,
      screenReaderMode: false,
      theme,
      allowProposedApi: true,
    });

    // Ensure xterm.js always processes navigation/history keys directly instead of
    // letting outer app keybindings swallow or mangle them while the terminal is focused.
    terminal.attachCustomKeyEventHandler((event) => {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.stopPropagation();
      }
      return true;
    });

    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.open(container);

    const fitTerminal = () => {
      if (disposed || !activeRef.current) return;
      try {
        fitAddon.fit();
      } catch {
        /* container may not have dimensions yet */
      }
    };

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;

    const initialFrameId = requestAnimationFrame(() => {
      if (disposed) return;
      fitTerminal();
      if (activeRef.current) terminal.focus();
    });

    const subscription = trpcClient.terminalRouter.subscribe.subscribe(
      { sessionId },
      {
        onData: (payload) => {
          if (disposed || !payload || typeof payload !== 'object') return;
          const data = (payload as { data?: unknown }).data;
          if (typeof data === 'string') terminal.write(data);
        },
        onError: () => {
          if (disposed) return;
          terminal.write('\r\n\x1b[90m[processo encerrado]\x1b[0m\r\n');
          onExited?.();
        },
      },
    );

    const inputQueue = createTerminalInputQueue(
      (data) => trpcClient.terminalRouter.write.mutate({ sessionId, data }),
      () => {
        if (!disposed) terminal.write('\r\n\x1b[31m[Input delivery failed. Input paused; reopen the terminal before continuing.]\x1b[0m\r\n');
      },
    );
    const dataDisposable = terminal.onData((data) => {
      void inputQueue.enqueue(data);
    });

    const resizeDisposable = terminal.onResize(({ cols, rows }) => {
      void trpcClient.terminalRouter.resize.mutate({ sessionId, cols, rows }).catch(() => undefined);
    });

    const selectionId = `terminal:${sessionId}`;
    const selectionDisposable = terminal.onSelectionChange?.(() => {
      if (!terminal.hasSelection?.()) clearExternalSelection(selectionId);
    });

    const focusTerminal = () => {
      clearExternalSelection(selectionId);
      terminal.focus();
    };
    const handleMouseUp = (event: MouseEvent) => {
      if (!activeRef.current || !terminal.hasSelection()) return;
      const text = terminal.getSelection().trim();
      if (!text) return;
      publishExternalSelection({
        id: selectionId,
        text,
        sourceLabel: labelRef.current?.trim() || 'Terminal',
        sourceKind: 'terminal',
        rect: {
          left: event.clientX,
          top: event.clientY - 14,
          right: event.clientX,
          bottom: event.clientY + 4,
          width: 1,
          height: 18,
        },
      });
    };
    container.addEventListener('mousedown', focusTerminal);
    container.addEventListener('mouseup', handleMouseUp);

    const resizeObserver = new ResizeObserver(() => fitTerminal());
    resizeObserver.observe(container);

    const handleWindowResize = () => fitTerminal();
    window.addEventListener('resize', handleWindowResize);

    return () => {
      disposed = true;
      inputQueue.dispose();
      cancelAnimationFrame(initialFrameId);
      window.removeEventListener('resize', handleWindowResize);
      resizeObserver.disconnect();
      container.removeEventListener('mousedown', focusTerminal);
      container.removeEventListener('mouseup', handleMouseUp);
      selectionDisposable?.dispose();
      clearExternalSelection(selectionId);
      dataDisposable.dispose();
      resizeDisposable.dispose();
      subscription.unsubscribe();
      // xterm 5.5 queues an uncancellable viewport startup timer in open(). Let it
      // drain before releasing renderer services; subscriptions and our callbacks are
      // already detached above, so a closed view cannot accept more input/output.
      setTimeout(() => terminal.dispose(), 0);
      terminalRef.current = null;
      fitAddonRef.current = null;
    };
  }, [onExited, sessionId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Theme changes update CSS tokens read by getTerminalTheme.
  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal) return;
    terminal.options.theme = getTerminalTheme();
  }, [themeKey]);

  useEffect(() => {
    if (!active) {
      clearExternalSelection(`terminal:${sessionId}`);
      return;
    }
    const frameId = requestAnimationFrame(() => {
      try {
        fitAddonRef.current?.fit();
      } catch {
        /* ignore */
      }
      terminalRef.current?.focus();
    });
    return () => cancelAnimationFrame(frameId);
  }, [active, sessionId]);

  return (
    <div
      ref={containerRef}
      data-selection-comment-owner="terminal"
      className={`lk-terminal-view lk-glass-surface ${styles.container}`}
      style={{
        display: 'flex',
        visibility: active ? 'visible' : 'hidden',
        position: active ? 'relative' : 'absolute',
        inset: active ? undefined : 0,
        pointerEvents: active ? 'auto' : 'none',
      }}
    />
  );
}
