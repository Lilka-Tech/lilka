import './StatusBar.css';

interface StatusBarProps {
  projectName: string;
  language: string;
  cursorPosition: { line: number; col: number } | null;
  agentStatus: 'idle' | 'thinking' | 'executing';
}

export function StatusBar({ projectName, language, cursorPosition, agentStatus }: StatusBarProps) {
  return (
    <div className="status-bar">
      <div className="status-bar__left">
        <span className="status-bar__item">{projectName || 'No project'}</span>
        {language && <span className="status-bar__item">{language}</span>}
        <span className="status-bar__item">UTF-8</span>
      </div>
      <div className="status-bar__right">
        <span className={`status-bar__item status-bar__agent--${agentStatus}`}>
          {agentStatus === 'idle'
            ? '● Agent: idle'
            : agentStatus === 'thinking'
              ? '◉ Agent: thinking...'
              : '◉ Agent: executing...'}
        </span>
        {cursorPosition && (
          <span className="status-bar__item">
            Ln {cursorPosition.line}, Col {cursorPosition.col}
          </span>
        )}
      </div>
    </div>
  );
}
