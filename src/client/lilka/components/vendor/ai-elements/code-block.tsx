import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import styles from './ai-elements.module.css';

export interface CodeBlockProps {
  code: string;
  language?: string;
  className?: string;
  showCopy?: boolean;
}

export function CodeBlock({ code, language = 'text', className, showCopy = true }: CodeBlockProps) {
  return (
    <div className={cn(styles.codeBlockRoot, className)}>
      <div className={styles.codeBlockHeader}>
        <span>{language}</span>
        {showCopy ? <CodeBlockCopyButton code={code} /> : null}
      </div>
      <pre className={styles.codeBlockPre}>
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function CodeBlockCopyButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <button type="button" className={styles.codeBlockCopyBtn} onClick={() => void handleCopy()}>
      {copied ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
      <span>{copied ? 'Copied' : 'Copy'}</span>
    </button>
  );
}
