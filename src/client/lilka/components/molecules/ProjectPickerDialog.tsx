import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { Text } from '@/client/lilka/components/ui/text';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';

const GLOBAL_SCOPE_SENTINEL = '__global_dotagents__';

export interface ProjectPickerDialogProps {
  title?: string;
  description?: string;
  onSelect: (projectId: string) => void;
  onSelectGlobal?: () => void;
  allowGlobal?: boolean;
  globalLabel?: string;
  globalDescription?: string;
  onClose: () => void;
  /** When true the dialog is in a pending state (e.g. copying). */
  isPending?: boolean;
}

const listStyle: CSSProperties = {
  maxHeight: 320,
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};

const itemStyle = (selected: boolean): CSSProperties => ({
  width: '100%',
  border: selected ? '1px solid var(--lk-accent)' : '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: '10px 12px',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
  background: selected ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
});

export function ProjectPickerDialog({
  title = uiText('components.select.project.3d8174'),
  description,
  onSelect,
  onSelectGlobal,
  allowGlobal = false,
  globalLabel = 'Global (~/.agents)',
  globalDescription = 'Disponível para todos os projetos em ~/.agents',
  onClose,
  isPending = false,
}: ProjectPickerDialogProps) {
  const { projects, isLoading } = useProjects();
  const [selectedId, setSelectedId] = useState<string | null>(allowGlobal ? GLOBAL_SCOPE_SENTINEL : null);

  // Auto-select when there is only one project (and global is not offered)
  useEffect(() => {
    if (!allowGlobal && projects.length === 1 && !selectedId) {
      setSelectedId(projects[0].id);
    }
  }, [allowGlobal, projects, selectedId]);

  const handleConfirm = () => {
    if (!selectedId) return;
    if (selectedId === GLOBAL_SCOPE_SENTINEL && allowGlobal) {
      onSelectGlobal?.();
      return;
    }
    onSelect(selectedId);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      pending={isPending}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <Icon name="Folder" size="sm" aria-hidden="true" />
          {title}
        </span>
      }
      description={description}
      size="custom"
      width={440}
      footer={
        <>
          <Button size="sm" onClick={onClose} disabled={isPending}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" onClick={handleConfirm} disabled={!selectedId || isPending}>
            {isPending ? uiText('components.processing.53acce') : uiText('components.confirm.81b4b6')}
          </Button>
        </>
      }
    >
      <div style={listStyle}>
        {allowGlobal && (
          <button
            type="button"
            onClick={() => setSelectedId(GLOBAL_SCOPE_SENTINEL)}
            style={itemStyle(selectedId === GLOBAL_SCOPE_SENTINEL)}
            aria-pressed={selectedId === GLOBAL_SCOPE_SENTINEL}
          >
            <Text as="span" size={16}>
              <Icon name="Web" size="sm" />
            </Text>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text as="div" size={13} weight={600} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{globalLabel}</Text>
              <Text as="div" size={11} tone="muted" style={{ marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {globalDescription}
              </Text>
            </div>
          </button>
        )}
        {isLoading && (
          <Text as="div" size={12} tone="muted" style={{ padding: 16, textAlign: 'center' }}>{uiText('components.loading.projects.38fcd6')}</Text>
        )}
        {!isLoading && !allowGlobal && projects.length === 0 && (
          <Text as="div" size={12} tone="muted" style={{ padding: 16, textAlign: 'center' }}>{uiText('components.no.projects.found.4156e4')}</Text>
        )}
        {projects.map((project) => (
          <button
            key={project.id}
            type="button"
            onClick={() => setSelectedId(project.id)}
            style={itemStyle(selectedId === project.id)}
            aria-pressed={selectedId === project.id}
          >
            <Text as="span" size={16}>
              <Icon name="Folder" size="sm" />
            </Text>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text as="div" size={13} weight={600} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{project.name}</Text>
              {project.description && (
                <Text as="div" size={11} tone="muted" style={{ marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {project.description}
                </Text>
              )}
            </div>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
