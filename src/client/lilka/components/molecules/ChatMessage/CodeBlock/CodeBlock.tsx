import type React from 'react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';

export const CodeBlock: React.FC<{ className?: string; children?: React.ReactNode }> = ({
  className,
  children,
}) => {
  const match = /language-(\w+)/.exec(className || '');
  const code = String(children).replace(/\n$/, '');

  if (match) {
    return (
      <SyntaxHighlighter
        style={oneDark}
        language={match[1]}
        PreTag="div"
        customStyle={{ margin: '8px 0', borderRadius: '6px', fontSize: '13px' }}
      >
        {code}
      </SyntaxHighlighter>
    );
  }

  return (
    <code className="rounded-[3px] border border-[var(--tint-white-soft)] bg-[var(--tint-white-medium)] px-[5px] py-px font-mono text-[0.85em] text-[var(--on-surface)]">
      {children}
    </code>
  );
};
