import { useTerminal } from '@client/lilka/features/code/hooks/useTerminal';

interface TerminalPanelProps {
  sessionId: string | null;
}

export function TerminalPanel({ sessionId }: TerminalPanelProps) {
  const { containerRef } = useTerminal({ sessionId });
  // Outer container uses the warm-obsidian surface; xterm renders its own
  // canvas/DOM inside and is not styled here (third-party).
  return <div ref={containerRef} className="h-full w-full bg-surface font-mono text-sm" />;
}
