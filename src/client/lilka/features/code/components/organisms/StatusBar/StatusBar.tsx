import { cn } from '@/client/lilka/lib/utils';

interface StatusBarProps {
  projectName: string;
  language: string;
  cursorPosition: { line: number; col: number } | null;
  agentStatus: 'idle' | 'thinking' | 'executing';
}

export function StatusBar({ projectName, language, cursorPosition, agentStatus }: StatusBarProps) {
  const agentColor =
    agentStatus === 'idle' ? 'text-[color:var(--success)]' : 'text-[color:var(--warning)]';

  return (
    <div className="flex h-6 items-center justify-between border-t border-[color:var(--outline-variant)] bg-[color:var(--surface-container-lowest)] px-4 text-[11px] text-[color:var(--on-surface-variant)]">
      <div className="flex gap-4">
        <span className="whitespace-nowrap">{projectName || 'No project'}</span>
        {language && <span className="whitespace-nowrap">{language}</span>}
        <span className="whitespace-nowrap">UTF-8</span>
      </div>
      <div className="flex gap-4">
        <span className={cn('whitespace-nowrap', agentColor)}>
          {agentStatus === 'idle'
            ? '● Agent: idle'
            : agentStatus === 'thinking'
              ? '◉ Agent: thinking...'
              : '◉ Agent: executing...'}
        </span>
        {cursorPosition && (
          <span className="whitespace-nowrap">
            Ln {cursorPosition.line}, Col {cursorPosition.col}
          </span>
        )}
      </div>
    </div>
  );
}
