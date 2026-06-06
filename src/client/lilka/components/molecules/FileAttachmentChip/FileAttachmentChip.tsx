import type React from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';

interface FileAttachmentChipProps {
  name: string;
  extension?: string;
  onRemove?: () => void;
}

export const FileAttachmentChip: React.FC<FileAttachmentChipProps> = ({ name, extension, onRemove }) => {
  const displayName = name.trim() || 'Arquivo sem nome';
  const displayExtension = extension?.trim().replace(/^\./u, '').toLowerCase();
  const fileLabel = displayExtension ? `${displayName}, ${displayExtension}` : displayName;

  return (
    <span
      className="inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--outline)] bg-[var(--surface-container-high)] py-1 pr-1 pl-2 text-xs text-[var(--on-surface)] sm:max-w-[280px]"
      title={fileLabel}
    >
      <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{displayName}</span>
      {displayExtension ? (
        <span
          className="max-w-14 flex-shrink-0 overflow-hidden text-ellipsis whitespace-nowrap rounded-[var(--radius-xs)] bg-[var(--surface-container-low)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--on-surface-variant)]"
          aria-hidden="true"
        >
          {displayExtension}
        </span>
      ) : null}
      {onRemove && (
        <button
          type="button"
          className="-my-1.5 -mr-1.5 inline-flex min-h-11 min-w-11 flex-shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] border-none bg-transparent p-0 text-inherit opacity-70 hover:bg-[var(--surface-container-low)] hover:opacity-100 focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
          onClick={onRemove}
          aria-label={`Remover anexo ${displayName}`}
          title={`Remover anexo ${displayName}`}
        >
          <Icon name="X" size="sm" aria-hidden="true" />
        </button>
      )}
    </span>
  );
};
