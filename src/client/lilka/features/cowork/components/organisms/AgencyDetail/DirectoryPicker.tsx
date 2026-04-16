import type React from 'react';
import { Icon } from '@/client/lilka/components/ui/icon';
import { Button } from '@/client/lilka/components/ui/button';

interface DirectoryPickerProps {
  browsePath: string;
  directories: Array<{ name: string; path: string }>;
  onSelect: (path: string) => void;
  onNavigate: (path: string) => void;
  onNavigateUp: () => void;
}

export const DirectoryPicker: React.FC<DirectoryPickerProps> = ({ browsePath, directories, onSelect, onNavigate, onNavigateUp }) => {
  return (
    <div
      style={{
        background: 'var(--surface-container-lowest)',
        border: '1px solid var(--outline-variant)',
        borderRadius: 'var(--radius-sm)',
        padding: 'var(--spacing-2)',
        marginTop: 'var(--spacing-1)',
        maxHeight: 160,
        overflowY: 'auto',
        fontSize: 'var(--text-xs)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--spacing-1)',
          marginBottom: 'var(--spacing-1)',
          color: 'var(--on-surface-variant)',
        }}
      >
        <span
          style={{
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {browsePath}
        </span>
        <Button variant="primary" size="sm" onClick={() => onSelect(browsePath)}>
          Selecionar
        </Button>
      </div>
      <button
        type="button"
        style={{
          cursor: 'pointer',
          padding: '2px 4px',
          borderRadius: 3,
          color: 'var(--on-surface-variant)',
          background: 'transparent',
          border: 0,
          textAlign: 'left',
          width: '100%',
        }}
        onClick={onNavigateUp}
        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--surface-container-low)')}
        onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
      >
        ..
      </button>
      {directories.map((directory) => (
        <button
          type="button"
          key={directory.path}
          style={{
            cursor: 'pointer',
            padding: '2px 4px',
            borderRadius: 3,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            background: 'transparent',
            border: 0,
            textAlign: 'left',
            width: '100%',
          }}
          onClick={() => onNavigate(directory.path)}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--surface-container-low)')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
        >
          <Icon name="folder" size={12} />
          {directory.name}
        </button>
      ))}
    </div>
  );
};
