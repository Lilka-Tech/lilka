import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export type ChatAction = 'rename' | 'delete' | 'export-json' | 'export-md';

export interface ChatActionsMenuProps {
  onAction: (action: ChatAction) => void;
}

const itemStyle: CSSProperties = {
  display: 'flex',
  width: '100%',
  padding: '6px 10px',
  border: 0,
  background: 'transparent',
  textAlign: 'left',
  fontSize: 12.5,
  color: 'var(--lk-fg)',
  cursor: 'pointer',
  borderRadius: 6,
  fontFamily: 'inherit',
};

const dangerItemStyle: CSSProperties = {
  ...itemStyle,
  color: 'var(--lk-danger, #c53030)',
};

/**
 * ChatActionsMenu — kebab menu at the chat header. Exposes Rename, Delete and
 * Export (JSON/markdown). Rename/Delete are wired in `ChatPage`; exports are
 * local synthesis (download as blob).
 */
export function ChatActionsMenu({ onAction }: ChatActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const handle = (action: ChatAction) => {
    setOpen(false);
    onAction(action);
  };

  return (
    <div ref={wrapperRef} style={{ position: 'relative' }}>
      <Button variant="ghost" size="sm" iconOnly aria-label="Mais ações" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="Dots" size="sm" />
      </Button>
      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            background: 'var(--lk-panel)',
            border: '1px solid var(--lk-border-strong)',
            borderRadius: 8,
            boxShadow: 'var(--lk-sh-3)',
            padding: 4,
            minWidth: 180,
            zIndex: 90,
          }}
        >
          <button type="button" role="menuitem" style={itemStyle} onClick={() => handle('rename')}>
            Renomear conversa
          </button>
          <button type="button" role="menuitem" style={itemStyle} onClick={() => handle('export-json')}>
            Exportar JSON
          </button>
          <button type="button" role="menuitem" style={itemStyle} onClick={() => handle('export-md')}>
            Exportar markdown
          </button>
          <div style={{ height: 1, margin: '4px 2px', background: 'var(--lk-border)' }} />
          <button type="button" role="menuitem" style={dangerItemStyle} onClick={() => handle('delete')}>
            Deletar conversa
          </button>
        </div>
      )}
    </div>
  );
}
