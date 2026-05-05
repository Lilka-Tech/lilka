import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { type ITheme, Terminal } from '@xterm/xterm';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import { colorWithAlpha, readWorkbenchThemeSnapshot, type WorkbenchThemeMode } from '@/client/lilka/features/appearance/workbenchTheme';
import { trpc, trpcClient } from '@/client/lilka/service';

interface UseTerminalOptions {
  sessionId: string | null;
  onError?: (message: string) => void;
}

function buildTerminalTheme(mode: WorkbenchThemeMode): ITheme {
  const colors = readWorkbenchThemeSnapshot(mode);
  const selectionBackground = colorWithAlpha(colors.accent, 0.32, mode === 'light' ? 'rgba(143, 70, 199, 0.24)' : 'rgba(189, 147, 249, 0.28)');

  return {
    background: colors.panel,
    foreground: colors.fg,
    cursor: colors.accent,
    cursorAccent: colors.bg,
    selectionBackground,
    black: colors.bg,
    red: colors.err,
    green: colors.ok,
    yellow: colors.run,
    blue: colors.info,
    magenta: colors.accent,
    cyan: colors.accent2,
    white: colors.fg2,
    brightBlack: colors.fg4,
    brightRed: colors.err,
    brightGreen: colors.ok,
    brightYellow: colors.run,
    brightBlue: colors.info,
    brightMagenta: colors.accent,
    brightCyan: colors.accent2,
    brightWhite: colors.fg,
  };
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
  const { effectiveTheme, colorTheme, themeTokens } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const lastSizeRef = useRef<{ cols: number; rows: number } | null>(null);
  const latestThemeRef = useRef<WorkbenchThemeMode>(effectiveTheme);
  latestThemeRef.current = effectiveTheme;
  const themeSignature = useMemo(
    () =>
      `${colorTheme?.id ?? 'builtin'}:${effectiveTheme}:${Object.entries(themeTokens)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, value]) => `${key}:${value}`)
        .join('|')}`,
    [colorTheme?.id, effectiveTheme, themeTokens],
  );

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
      theme: buildTerminalTheme(latestThemeRef.current),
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

    const dataDisposable = terminal.onData((data) => {
      trpcClient.terminalRouter.write.mutate({ sessionId: currentSessionId, data }).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[terminal] write failed: ${message}`);
      });
    });

    const resizeDisposable = terminal.onResize(({ cols, rows }) => {
      const lastSize = lastSizeRef.current;
      if (lastSize?.cols === cols && lastSize.rows === rows) return;
      lastSizeRef.current = { cols, rows };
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
      dataDisposable.dispose();
      resizeDisposable.dispose();
      subscription.unsubscribe();
      terminalRef.current = null;
      fitAddonRef.current = null;
      lastSizeRef.current = null;
      terminal.dispose();
    };
  }, [sessionId, fit]);

  useEffect(() => {
    void themeSignature;
    const frame = requestAnimationFrame(() => {
      if (terminalRef.current) terminalRef.current.options.theme = buildTerminalTheme(effectiveTheme);
    });
    return () => cancelAnimationFrame(frame);
  }, [effectiveTheme, themeSignature]);

  return { containerRef, fit, focus };
}
