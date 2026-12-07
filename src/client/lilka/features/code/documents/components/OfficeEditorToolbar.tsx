import { type CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { LinkButton } from '@/client/lilka/components/atoms/LinkButton';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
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
    <div style={toolbarStyle} role="toolbar" aria-label={uiText('code.document.tools.e17b14')}>
      <Icon name={icon} size="sm" style={{ color: 'var(--lk-fg-2)' }} />
      <Text as="span" size={13} weight={600} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 240 }} title={name}>
        {name}
      </Text>
      <div style={{ display: 'inline-flex', border: '1px solid var(--lk-border)', borderRadius: 6, overflow: 'hidden' }}>
        <Button type="button" variant="ghost" size="sm" style={toggleStyle(mode === 'read')} onClick={onRead} aria-pressed={mode === 'read'}>
          <Icon name="Eye" size="sm" /> {uiText('components.read.a8af6d')}
        </Button>
        {editable && (
          <Button type="button" variant="ghost" size="sm" style={toggleStyle(mode === 'edit')} onClick={onEdit} aria-pressed={mode === 'edit'}>
            <Icon name="Pencil" size="sm" /> {uiText('chat.edit.2b5f23')}
          </Button>
        )}
      </div>
      {mode === 'edit' && (
        <Button type="button" size="sm" disabled={!canSave} onClick={onSave}>
          <Icon name="Check" size="sm" /> {uiText('chat.save.93bf2d')}
        </Button>
      )}
      <div style={{ flex: 1 }} />
      <Button type="button" variant="ghost" size="sm" onClick={onAskAi}>
        <Icon name="Sparkles" size="sm" /> {uiText('components.ask.ai.5d7b75')}
      </Button>
      <LinkButton variant="ghost" size="sm" href={downloadUrl} download={name} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <Icon name="Download" size="sm" /> {uiText('components.download.aaf7c7')}
      </LinkButton>
    </div>
  );
}
