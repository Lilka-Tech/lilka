import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { focusFirstMenuItem, rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './AttachmentPicker.module.css';

export interface AttachmentItem {
  id: string;
  name: string;
  size: number;
  extension: string;
  path?: string;
  file?: File;
  mimeType?: string;
}

export interface AttachmentPickerProps {
  onAttachmentsSelected: (attachments: AttachmentItem[]) => void;
  disabled?: boolean;
  /** Opens the native file chooser directly instead of the mixed attachment menu. */
  filesOnly?: boolean;
  /** Active project ID — when provided, enables recordings and harness attachment sections. */
  projectId?: string | null;
}

export function AttachmentPicker({ onAttachmentsSelected, disabled, filesOnly = false, projectId: projectIdProp }: AttachmentPickerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuListRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const projectId = projectIdProp ?? undefined;
  const [menuOpen, setMenuOpen] = useState(false);

  const recordingsQuery = trpc.recordingRouter.listByProject.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId) && menuOpen });
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery(
    { projectId: projectId ?? '' },
    { enabled: Boolean(projectId) && menuOpen, staleTime: 60000 },
  );
  const agenciesQuery = trpc.agencyRouter.queryAgenciesByProject.useQuery(
    { projectId: projectId ?? '' },
    { enabled: Boolean(projectId) && menuOpen, staleTime: 60000 },
  );

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (menuOpen) focusFirstMenuItem(menuListRef.current);
  }, [menuOpen]);

  const handleFilesSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const next: AttachmentItem[] = [];
    for (const file of Array.from(files)) {
      next.push({
        id: `${file.name}-${file.lastModified}-${file.size}`,
        name: file.name,
        extension: file.name.split('.').pop() || '',
        size: file.size,
        file,
        mimeType: file.type || 'application/octet-stream',
      });
    }
    onAttachmentsSelected(next);
    e.target.value = '';
    setMenuOpen(false);
  };

  const selectLocalFiles = async () => {
    if (window.electronAPI?.selectFiles) {
      const paths = await window.electronAPI.selectFiles();
      if (paths.length === 0) return;
      onAttachmentsSelected(
        paths.map((filePath) => {
          const name = filePath.split(/[\\/]/).pop() || filePath;
          return {
            id: `local-${filePath}`,
            name,
            extension: name.split('.').pop() || '',
            size: 0,
            path: filePath,
            mimeType: 'application/octet-stream',
          };
        }),
      );
      setMenuOpen(false);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleSelectRecording = (recording: NonNullable<typeof recordingsQuery.data>[number]) => {
    onAttachmentsSelected([
      {
        id: recording.id,
        name: recording.name,
        extension: 'webm',
        size: recording.fileSize,
        path: `/api/recordings/${projectId}/${recording.filename}`,
        mimeType: 'video/webm',
      },
    ]);
    setMenuOpen(false);
  };

  const handleSelectHarnessItem = (kind: 'agent' | 'agency', item: { id: string; name: string }) => {
    onAttachmentsSelected([
      {
        id: `harness-${kind}-${item.id}`,
        name: item.name,
        extension: kind,
        size: 0,
        path: `harness://${kind}/${item.id}`,
        mimeType: `application/x-lilka-harness-${kind}`,
      },
    ]);
    setMenuOpen(false);
  };

  return (
    <div className={styles.root} ref={menuRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="sm"
        iconOnly
        disabled={disabled}
        onClick={() => (filesOnly ? void selectLocalFiles() : setMenuOpen(!menuOpen))}
        aria-label={filesOnly ? uiText('components.attach.files.24b833') : uiText('components.attach.a.file.recording.or.harness.item.78d0a8')}
        aria-haspopup={filesOnly ? undefined : 'menu'}
        aria-expanded={filesOnly ? undefined : menuOpen}
        className={styles.trigger}
      >
        <Icon name="Paperclip" size="sm" />
      </Button>

      {menuOpen && (
        <Stack
          ref={menuListRef}
          role="menu"
          aria-label={uiText('components.attach.a.file.recording.or.harness.item.78d0a8')}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              setMenuOpen(false);
              triggerRef.current?.focus();
              return;
            }
            rovingFocusOnKeyDown(event);
          }}
          gap={4}
          padding={8}
          className={styles.menu}
        >
          <Text as="div" size={11} weight={600} tone="muted" className={styles.sectionHeader}>
            {uiText('components.files.be74c5')}
          </Text>
          <Button variant="ghost" size="sm" onClick={() => void selectLocalFiles()} className={styles.alignStart}>
            <Icon name="Plus" size="sm" /> {uiText('components.choose.local.file.04d28d')}
          </Button>

          {projectId && (
            <>
              <div className={styles.divider} />
              <Text as="div" size={11} weight={600} tone="muted" className={styles.sectionHeader}>
                {uiText('components.recordings.af7ab8')}
              </Text>
              {recordingsQuery.isLoading && (
                <Text as="div" size={12} tone="muted" className={styles.hint}>
                  {uiText('components.loading.9e0a40')}
                </Text>
              )}
              {recordingsQuery.data?.map((rec) => (
                <Button key={rec.id} variant="ghost" size="sm" onClick={() => handleSelectRecording(rec)} className={styles.item}>
                  <Icon name="PlayO" size="sm" className={styles.icon} />
                  <span className={styles.label}>{rec.name}</span>
                </Button>
              ))}
              {recordingsQuery.data?.length === 0 && (
                <Text as="div" size={12} tone="muted" className={styles.hint}>
                  {uiText('components.no.recordings.found.4eb6b0')}
                </Text>
              )}
            </>
          )}

          <div className={styles.divider} />
          <Text as="div" size={11} weight={600} tone="muted" className={styles.sectionHeader}>
            {uiText('components.agents.9930c6')}
          </Text>
          {!projectId && (
            <Text as="div" size={12} tone="muted" className={styles.hint}>
              {uiText('components.select.a.project.to.attach.harness.resources.e2513b')}
            </Text>
          )}
          {agentsQuery.isError && (
            <Button variant="ghost" size="sm" onClick={() => void agentsQuery.refetch()}>
              {uiText('components.try.loading.agents.again.24fbb6')}
            </Button>
          )}
          {agentsQuery.isLoading && (
            <Text as="div" size={12} tone="muted" className={styles.hint}>
              {uiText('components.loading.9e0a40')}
            </Text>
          )}
          {agentsQuery.data?.map((agent) => (
            <Button key={agent.id} variant="ghost" size="sm" onClick={() => handleSelectHarnessItem('agent', agent)} className={styles.item}>
              <Icon name="Agents" size="sm" className={styles.icon} />
              <span className={styles.label}>{agent.displayName ?? agent.name}</span>
            </Button>
          ))}
          {!agentsQuery.isLoading && agentsQuery.data?.length === 0 && (
            <Text as="div" size={12} tone="muted" className={styles.hint}>
              {uiText('components.no.agents.437fc6')}
            </Text>
          )}

          <div className={styles.divider} />
          <Text as="div" size={11} weight={600} tone="muted" className={styles.sectionHeader}>
            {uiText('components.agencies.24a882')}
          </Text>
          {agenciesQuery.isError && (
            <Button variant="ghost" size="sm" onClick={() => void agenciesQuery.refetch()}>
              {uiText('components.try.loading.agencies.again.1eefd1')}
            </Button>
          )}
          {agenciesQuery.isLoading && (
            <Text as="div" size={12} tone="muted" className={styles.hint}>
              {uiText('components.loading.9e0a40')}
            </Text>
          )}
          {agenciesQuery.data?.map((agency) => (
            <Button key={agency.id} variant="ghost" size="sm" onClick={() => handleSelectHarnessItem('agency', agency)} className={styles.item}>
              <Icon name="Agency" size="sm" className={styles.icon} />
              <span className={styles.label}>{agency.name}</span>
            </Button>
          ))}
          {!agenciesQuery.isLoading && agenciesQuery.data?.length === 0 && (
            <Text as="div" size={12} tone="muted" className={styles.hint}>
              {uiText('components.no.agencies.0cc9ab')}
            </Text>
          )}
        </Stack>
      )}

      <input ref={fileInputRef} type="file" multiple hidden onChange={handleFilesSelected} aria-hidden="true" tabIndex={-1} />
    </div>
  );
}
