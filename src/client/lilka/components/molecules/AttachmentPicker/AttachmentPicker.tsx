import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { trpc } from '@/client/lilka/service';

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
}

export function AttachmentPicker({ onAttachmentsSelected, disabled }: AttachmentPickerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const activeProject = useOptionalActiveProject();
  const projectId = activeProject?.projectId;
  const [menuOpen, setMenuOpen] = useState(false);

  const recordingsQuery = trpc.recordingRouter.listByProject.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId) && menuOpen });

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

  return (
    <div style={{ position: 'relative' }} ref={menuRef}>
      <Button
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={() => setMenuOpen(!menuOpen)}
        aria-label="Anexar arquivo ou gravação"
        style={{ minHeight: 44 }}
      >
        <Icon name="Folder" size="sm" /> Anexar
      </Button>

      {menuOpen && (
        <div
          style={{
            position: 'absolute',
            bottom: '100%',
            left: 0,
            marginBottom: 8,
            background: 'var(--lk-bg)',
            border: '1px solid var(--lk-border)',
            borderRadius: 8,
            boxShadow: 'var(--lk-sh-2)',
            padding: 8,
            zIndex: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            minWidth: 240,
            maxHeight: 300,
            overflowY: 'auto',
          }}
        >
          <Button variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()} style={{ justifyContent: 'flex-start' }}>
            <Icon name="Plus" size="sm" /> Escolher arquivo local
          </Button>

          {projectId && (
            <>
              <div style={{ height: 1, background: 'var(--lk-border)', margin: '4px 0' }} />
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-3)', padding: '4px 8px' }}>Gravações do Projeto</div>
              {recordingsQuery.isLoading && <div style={{ padding: '4px 8px', fontSize: 12 }}>Carregando...</div>}
              {recordingsQuery.data?.map((rec) => (
                <Button
                  key={rec.id}
                  variant="ghost"
                  size="sm"
                  onClick={() => handleSelectRecording(rec)}
                  style={{ justifyContent: 'flex-start', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  <Icon name="PlayO" size="sm" style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rec.name}</span>
                </Button>
              ))}
              {recordingsQuery.data?.length === 0 && (
                <div style={{ padding: '4px 8px', fontSize: 12, color: 'var(--lk-fg-3)' }}>Nenhuma gravação encontrada</div>
              )}
            </>
          )}
        </div>
      )}

      <input ref={fileInputRef} type="file" multiple hidden onChange={handleFilesSelected} aria-hidden="true" tabIndex={-1} />
    </div>
  );
}
