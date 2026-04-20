import { Check, Copy } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { cn } from '@/client/lilka/lib/utils';

export type CopyButtonVariant = 'icon' | 'pill';

export interface CopyButtonProps {
  text: string;
  /**
   * Visual variant.
   * - `icon` (default): compact 28x28 icon-only button. Designed to be placed by a
   *   parent that handles positioning/hover-reveal (e.g. `ChatMessage`).
   * - `pill`: bordered, padded button with icon + text label. Always visible;
   *   intended for inline placement next to a section header (e.g. `TaskDetailModal`).
   */
  variant?: CopyButtonVariant;
  /** Optional label override for the pill variant (defaults: "Copiar" / "Copiado"). */
  label?: string;
}

export const CopyButton: React.FC<CopyButtonProps> = ({ text, variant = 'icon', label }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const isPill = variant === 'pill';
  const pillLabel = label ?? 'Copiar';
  const pillLabelCopied = 'Copiado';

  return (
    <button
      type="button"
      className={cn(
        'inline-flex cursor-pointer items-center justify-center',
        'rounded-[var(--radius-sm)] border bg-transparent',
        'transition-[background,color,border-color] duration-150 ease-out',
        'focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]',
        isPill
          ? [
              'gap-[var(--spacing-1)] px-[var(--spacing-2)] py-[var(--spacing-1)] text-xs',
              'border-[var(--outline-variant)] text-[var(--on-surface-variant)]',
              'hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)]',
              'focus-visible:bg-[var(--surface-container-high)] focus-visible:text-[var(--on-surface)]',
            ]
          : [
              'h-7 w-7 border-transparent text-[var(--on-surface-variant)]',
              'hover:border-[var(--outline-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)]',
              'focus-visible:border-[var(--outline-variant)] focus-visible:bg-[var(--surface-container-high)] focus-visible:text-[var(--on-surface)]',
            ],
      )}
      onClick={handleCopy}
      aria-label={copied ? 'Copiado' : 'Copiar mensagem'}
      title={copied ? 'Copiado!' : 'Copiar texto'}
    >
      <span className="relative inline-flex h-4 w-4 items-center justify-center">
        <Copy aria-hidden="true" className={cn('absolute h-4 w-4 transition-opacity duration-150 ease-out', copied ? 'opacity-0' : 'opacity-100')} />
        <Check
          aria-hidden="true"
          className={cn('absolute h-4 w-4 text-[var(--success)] transition-opacity duration-150 ease-out', copied ? 'opacity-100' : 'opacity-0')}
        />
      </span>
      {isPill && <span className="whitespace-nowrap">{copied ? pillLabelCopied : pillLabel}</span>}
    </button>
  );
};
