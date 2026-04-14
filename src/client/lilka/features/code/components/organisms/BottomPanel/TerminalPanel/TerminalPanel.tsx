import { useTerminal } from '@client/lilka/features/code/hooks/useTerminal';

interface TerminalPanelProps {
  sessionId: string | null;
}

export function TerminalPanel({ sessionId }: TerminalPanelProps) {
  const { containerRef } = useTerminal({ sessionId });
  return (
    <div ref={containerRef} style={{ width: '100%', height: '100%', background: '#11111b' }} />
  );
}
