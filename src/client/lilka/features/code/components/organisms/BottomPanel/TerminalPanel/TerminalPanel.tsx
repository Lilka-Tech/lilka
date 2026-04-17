import { useTerminal } from '@client/lilka/features/code/hooks/useTerminal';

interface TerminalPanelProps {
  sessionId: string | null;
}

export function TerminalPanel({ sessionId }: TerminalPanelProps) {
  const { containerRef } = useTerminal({ sessionId });
  return <div ref={containerRef} className="h-full w-full bg-[#11111b]" />;
}
