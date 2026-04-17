import type React from 'react';
import { Button } from '@/client/lilka/components/ui/button';
import { Icon } from '@/client/lilka/components/ui/icon';

interface DirectoryPickerProps {
  browsePath: string;
  directories: Array<{ name: string; path: string }>;
  onSelect: (path: string) => void;
  onNavigate: (path: string) => void;
  onNavigateUp: () => void;
}

// hover backgrounds converted from onMouseEnter/Leave handlers to Tailwind `hover:` — visually equivalent.
export const DirectoryPicker: React.FC<DirectoryPickerProps> = ({ browsePath, directories, onSelect, onNavigate, onNavigateUp }) => {
  return (
    <div className="mt-[var(--spacing-1)] max-h-40 overflow-y-auto rounded-[var(--radius-sm)] border border-[color:var(--outline-variant)] bg-[color:var(--surface-container-lowest)] p-[var(--spacing-2)] text-[length:var(--text-xs)]">
      <div className="mb-[var(--spacing-1)] flex items-center gap-[var(--spacing-1)] text-[color:var(--on-surface-variant)]">
        <span className="flex-1 overflow-hidden text-ellipsis whitespace-nowrap">{browsePath}</span>
        <Button variant="primary" size="sm" onClick={() => onSelect(browsePath)}>
          Selecionar
        </Button>
      </div>
      <button
        type="button"
        className="w-full cursor-pointer rounded-[3px] border-0 bg-transparent px-1 py-0.5 text-left text-[color:var(--on-surface-variant)] hover:bg-[color:var(--surface-container-low)]"
        onClick={onNavigateUp}
      >
        ..
      </button>
      {directories.map((directory) => (
        <button
          type="button"
          key={directory.path}
          className="flex w-full cursor-pointer items-center gap-1 rounded-[3px] border-0 bg-transparent px-1 py-0.5 text-left hover:bg-[color:var(--surface-container-low)]"
          onClick={() => onNavigate(directory.path)}
        >
          <Icon name="folder" size={12} />
          {directory.name}
        </button>
      ))}
    </div>
  );
};
