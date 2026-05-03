import type React from 'react';

interface FileAttachmentChipProps {
  name: string;
  extension?: string;
  onRemove?: () => void;
}

export const FileAttachmentChip: React.FC<FileAttachmentChipProps> = ({ name, onRemove }) => {
  return (
    <span className="inline-flex max-w-[250px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--outline)] bg-[var(--surface-container-high)] px-2 py-1 text-xs text-[var(--on-surface)]">
      <span className="overflow-hidden text-ellipsis whitespace-nowrap" title={name}>
        {name}
      </span>
      {onRemove && (
        <button
          type="button"
          className="flex-shrink-0 border-none bg-transparent p-0 text-xs leading-none text-inherit opacity-60 hover:opacity-100 cursor-pointer"
          onClick={onRemove}
          aria-label={`Remover ${name}`}
        >
          {'\u2715'}
        </button>
      )}
    </span>
  );
};
