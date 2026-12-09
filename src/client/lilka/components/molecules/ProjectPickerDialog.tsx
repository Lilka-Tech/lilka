import { type ReactNode, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { Text } from '@/client/lilka/components/ui/text';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ProjectPickerDialog.module.css';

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
  /** Optional extra controls rendered below the project list. */
  extra?: ReactNode;
}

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
  extra,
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
        <span className={styles.title}>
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
      <div className={styles.list}>
        {allowGlobal && (
          <button
            type="button"
            onClick={() => setSelectedId(GLOBAL_SCOPE_SENTINEL)}
            className={styles.item}
            style={{
              border: selectedId === GLOBAL_SCOPE_SENTINEL ? '1px solid var(--lk-accent)' : '1px solid var(--lk-border)',
              background: selectedId === GLOBAL_SCOPE_SENTINEL ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
            }}
            aria-pressed={selectedId === GLOBAL_SCOPE_SENTINEL}
          >
            <Text as="span" size={16}>
              <Icon name="Web" size="sm" />
            </Text>
            <div className={styles.entryBody}>
              <Text as="div" size={13} weight={600} className={styles.entryName}>
                {globalLabel}
              </Text>
              <Text as="div" size={11} tone="muted" className={styles.entryMeta}>
                {globalDescription}
              </Text>
            </div>
          </button>
        )}
        {isLoading && (
          <Text as="div" size={12} tone="muted" className={styles.listMessage}>
            {uiText('components.loading.projects.38fcd6')}
          </Text>
        )}
        {!isLoading && !allowGlobal && projects.length === 0 && (
          <Text as="div" size={12} tone="muted" className={styles.listMessage}>
            {uiText('components.no.projects.found.4156e4')}
          </Text>
        )}
        {projects.map((project) => (
          <button
            key={project.id}
            type="button"
            onClick={() => setSelectedId(project.id)}
            className={styles.item}
            style={{
              border: selectedId === project.id ? '1px solid var(--lk-accent)' : '1px solid var(--lk-border)',
              background: selectedId === project.id ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
            }}
            aria-pressed={selectedId === project.id}
          >
            <Text as="span" size={16}>
              <Icon name="Folder" size="sm" />
            </Text>
            <div className={styles.entryBody}>
              <Text as="div" size={13} weight={600} className={styles.entryName}>
                {project.name}
              </Text>
              {project.description && (
                <Text as="div" size={11} tone="muted" className={styles.entryMeta}>
                  {project.description}
                </Text>
              )}
            </div>
          </button>
        ))}
      </div>
      {extra}
    </Dialog>
  );
}
