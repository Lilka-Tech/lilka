import type React from 'react';
import { Icon } from '@/client/lilka/components/ui/icon';
import { cn } from '@/client/lilka/lib/utils';

export interface CommandInputMoleculeProps {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  onEnter?: () => void;
  autoFocus?: boolean;
  disabled?: boolean;
}

export const CommandInputMolecule: React.FC<CommandInputMoleculeProps> = ({
  value,
  onChange,
  placeholder = 'Type a command...',
  onEnter,
  autoFocus,
  disabled,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && onEnter) {
      onEnter();
    }
  };

  return (
    <div
      className={cn(
        'relative flex items-center gap-[var(--spacing-4)] rounded-full bg-surface-container-lowest px-[var(--spacing-6)] py-[var(--spacing-4)] transition-all duration-200',
        'focus-within:bg-surface-basis focus-within:shadow-[0_0_0_3px_rgba(6,182,212,0.08),0_0_20px_rgba(0,0,0,0.5)]',
      )}
    >
      <Icon name="search" className="shrink-0 text-primary" size={24} />
      <input
        className="flex-1 border-none bg-transparent font-[var(--font-family-base)] text-[length:var(--text-xl)] text-[var(--on-surface)] outline-none placeholder:text-[var(--on-surface-variant)] placeholder:opacity-50"
        value={value}
        onChange={onChange}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        // biome-ignore lint/a11y/noAutofocus: command input requires immediate focus for palette UX
        autoFocus={autoFocus}
      />
      {value && (
        <div className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] bg-surface-container-high text-[length:var(--text-lg)] font-bold text-[var(--on-surface-variant)]">
          ↵
        </div>
      )}
    </div>
  );
};
