import { type ChangeEvent, type CSSProperties, useEffect, useRef, useState } from 'react';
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
  /** Opens the native file chooser directly instead of the mixed attachment menu. */
  filesOnly?: boolean;
}

const sectionHeaderStyle: CSSProperties = { fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-3)', padding: '4px 8px' };
const dividerStyle: CSSProperties = { height: 1, background: 'var(--lk-border)', margin: '4px 0' };
const hintStyle: CSSProperties = { padding: '4px 8px', fontSize: 12, color: 'var(--lk-fg-3)' };
const itemStyle: CSSProperties = { justifyContent: 'flex-start', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const labelStyle: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

export function AttachmentPicker({ onAttachmentsSelected, disabled, filesOnly = false }: AttachmentPickerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const activeProject = useOptionalActiveProject();
  const projectId = activeProject?.projectId;
  const [menuOpen, setMenuOpen] = useState(false);

  const recordingsQuery = trpc.recordingRouter.listByProject.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId) && menuOpen });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { enabled: menuOpen, staleTime: 60000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { enabled: menuOpen, staleTime: 60000 });
  const browseSessionsQuery = trpc.browseSessionRouter.queryBrowseSessions.useQuery(undefined, { enabled: menuOpen, staleTime: 60000 });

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

  const handleSelectHarnessItem = (kind: 'agent' | 'agency' | 'browse-session', item: { id: string; name: string }) => {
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
    <div style={{ position: 'relative' }} ref={menuRef}>
      <Button
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={() => (filesOnly ? void selectLocalFiles() : setMenuOpen(!menuOpen))}
        aria-label={filesOnly ? 'Anexar arquivos' : 'Anexar arquivo, gravação ou item do harness'}
        style={{ minHeight: 44 }}
      >
        <Icon name="Paperclip" size="sm" /> Anexar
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
          <div style={sectionHeaderStyle}>Arquivos</div>
          <Button variant="ghost" size="sm" onClick={() => void selectLocalFiles()} style={{ justifyContent: 'flex-start' }}>
            <Icon name="Plus" size="sm" /> Escolher arquivo local
          </Button>

          {projectId && (
            <>
              <div style={dividerStyle} />
              <div style={sectionHeaderStyle}>Gravações</div>
              {recordingsQuery.isLoading && <div style={hintStyle}>Carregando...</div>}
              {recordingsQuery.data?.map((rec) => (
                <Button key={rec.id} variant="ghost" size="sm" onClick={() => handleSelectRecording(rec)} style={itemStyle}>
                  <Icon name="PlayO" size="sm" style={{ flexShrink: 0 }} />
                  <span style={labelStyle}>{rec.name}</span>
                </Button>
              ))}
              {recordingsQuery.data?.length === 0 && <div style={hintStyle}>Nenhuma gravação encontrada</div>}
            </>
          )}

          <div style={dividerStyle} />
          <div style={sectionHeaderStyle}>Agentes</div>
          {agentsQuery.isLoading && <div style={hintStyle}>Carregando...</div>}
          {agentsQuery.data?.map((agent) => (
            <Button key={agent.id} variant="ghost" size="sm" onClick={() => handleSelectHarnessItem('agent', agent)} style={itemStyle}>
              <Icon name="Agents" size="sm" style={{ flexShrink: 0 }} />
              <span style={labelStyle}>{agent.displayName ?? agent.name}</span>
            </Button>
          ))}
          {!agentsQuery.isLoading && agentsQuery.data?.length === 0 && <div style={hintStyle}>Nenhum agente</div>}

          <div style={dividerStyle} />
          <div style={sectionHeaderStyle}>Agências</div>
          {agenciesQuery.isLoading && <div style={hintStyle}>Carregando...</div>}
          {agenciesQuery.data?.map((agency) => (
            <Button key={agency.id} variant="ghost" size="sm" onClick={() => handleSelectHarnessItem('agency', agency)} style={itemStyle}>
              <Icon name="Agency" size="sm" style={{ flexShrink: 0 }} />
              <span style={labelStyle}>{agency.name}</span>
            </Button>
          ))}
          {!agenciesQuery.isLoading && agenciesQuery.data?.length === 0 && <div style={hintStyle}>Nenhuma agência</div>}

          <div style={dividerStyle} />
          <div style={sectionHeaderStyle}>Sessões do navegador</div>
          {browseSessionsQuery.isLoading && <div style={hintStyle}>Carregando...</div>}
          {browseSessionsQuery.data?.map((session) => (
            <Button key={session.id} variant="ghost" size="sm" onClick={() => handleSelectHarnessItem('browse-session', session)} style={itemStyle}>
              <Icon name="Web" size="sm" style={{ flexShrink: 0 }} />
              <span style={labelStyle}>{session.name}</span>
            </Button>
          ))}
          {!browseSessionsQuery.isLoading && browseSessionsQuery.data?.length === 0 && <div style={hintStyle}>Nenhuma sessão do navegador</div>}
        </div>
      )}

      <input ref={fileInputRef} type="file" multiple hidden onChange={handleFilesSelected} aria-hidden="true" tabIndex={-1} />
    </div>
  );
}
