import { type CSSProperties } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import type { OfficeEditorMode } from '../useOfficeDocumentEditor';

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 10px',
  background: 'var(--lk-bg-2)',
  borderBottom: '1px solid var(--lk-border)',
  flexWrap: 'wrap',
};

function toggleStyle(active: boolean): CSSProperties {
  return { borderRadius: 0, background: active ? 'var(--lk-accent-soft)' : 'transparent', color: active ? 'var(--lk-accent)' : 'var(--lk-fg-2)' };
}

export interface OfficeEditorToolbarProps {
  name: string;
  icon: IconName;
  editable: boolean;
  mode: OfficeEditorMode;
  onRead: () => void;
  onEdit: () => void;
  canSave: boolean;
  onSave: () => void;
  onAskAi: () => void;
  downloadUrl: string;
}

/** Shared toolbar (title, Ler/Editar toggle, Salvar, IA, Baixar) for office document viewers. */
export function OfficeEditorToolbar({ name, icon, editable, mode, onRead, onEdit, canSave, onSave, onAskAi, downloadUrl }: OfficeEditorToolbarProps) {
  return (
    <div style={toolbarStyle} role="toolbar" aria-label="Ferramentas do documento">
      <Icon name={icon} size="sm" style={{ color: 'var(--lk-fg-2)' }} />
      <span style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 240 }} title={name}>
        {name}
      </span>
      <div style={{ display: 'inline-flex', border: '1px solid var(--lk-border)', borderRadius: 6, overflow: 'hidden' }}>
        <button type="button" className="lk-btn lk-ghost lk-sm" style={toggleStyle(mode === 'read')} onClick={onRead} aria-pressed={mode === 'read'}>
          <Icon name="Eye" size="sm" /> Ler
        </button>
        {editable && (
          <button type="button" className="lk-btn lk-ghost lk-sm" style={toggleStyle(mode === 'edit')} onClick={onEdit} aria-pressed={mode === 'edit'}>
            <Icon name="Pencil" size="sm" /> Editar
          </button>
        )}
      </div>
      {mode === 'edit' && (
        <button type="button" className="lk-btn lk-sm" disabled={!canSave} onClick={onSave}>
          <Icon name="Check" size="sm" /> Salvar
        </button>
      )}
      <div style={{ flex: 1 }} />
      <button type="button" className="lk-btn lk-ghost lk-sm" onClick={onAskAi}>
        <Icon name="Sparkles" size="sm" /> Perguntar à IA
      </button>
      <a
        className="lk-btn lk-ghost lk-sm"
        href={downloadUrl}
        download={name}
        style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}
      >
        <Icon name="Download" size="sm" /> Baixar
      </a>
    </div>
  );
}
