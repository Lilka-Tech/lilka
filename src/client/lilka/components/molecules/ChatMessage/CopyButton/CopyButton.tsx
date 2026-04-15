import type React from 'react';
import { useState } from 'react';

export const CopyButton: React.FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <button
      type="button"
      className={
        'mt-[var(--spacing-2)] inline-flex cursor-pointer items-center justify-center gap-1 ' +
        'rounded-[var(--radius-sm)] border border-[var(--outline-variant)] bg-transparent ' +
        'px-[var(--spacing-2)] py-[3px] text-xs text-[var(--on-surface-variant)] ' +
        'opacity-0 transition-[opacity,background,color,border-color] duration-[120ms] ease-out ' +
        'group-hover:opacity-70 ' +
        'hover:opacity-100 hover:bg-[var(--surface-container-high)] hover:border-[var(--outline)] hover:text-[var(--on-surface)] ' +
        'focus-visible:opacity-100 focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]'
      }
      onClick={handleCopy}
      title={copied ? 'Copiado!' : 'Copiar texto'}
    >
      {copied ? '\u2713' : '\u2398'}
    </button>
  );
};
