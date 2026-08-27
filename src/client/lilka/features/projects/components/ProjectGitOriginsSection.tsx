import type { CSSProperties } from 'react';
import { useCallback, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FolderPickerDialog } from '@/client/lilka/components/molecules/FolderPickerDialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import type { ProjectGitOrigin, ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';

const blockStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 };
const rowStyle: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', minWidth: 0 };
const inputStyle: CSSProperties = {
  flex: '1 1 180px',
  minWidth: 0,
  height: 30,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '0 10px',
  fontSize: 12.5,
};
const itemStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: 10,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

export interface ProjectGitOriginsSectionProps {
  projectId: string;
  localOrigins: ProjectGitOrigin[];
  remoteSnapshot: ProjectSnapshot | null;
  canManage: boolean;
  onChanged?: () => void;
}

function resolveOrigins(localOrigins: ProjectGitOrigin[], remoteSnapshot: ProjectSnapshot | null): ProjectGitOrigin[] {
  if (localOrigins.length > 0) return localOrigins;
  return remoteSnapshot?.meta.gitOrigins ?? [];
}

export function ProjectGitOriginsSection({ projectId, localOrigins, remoteSnapshot, canManage, onChanged }: ProjectGitOriginsSectionProps) {
  const utils = trpc.useUtils();
  const origins = useMemo(() => resolveOrigins(localOrigins, remoteSnapshot), [localOrigins, remoteSnapshot]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [cloneRefs, setCloneRefs] = useState<string[] | null>(null);
  const [manualName, setManualName] = useState('');
  const [manualUrl, setManualUrl] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const syncMutation = trpc.projectRouter.syncProjectGitOrigins.useMutation({
    onSuccess: async () => {
      setStatusMessage('Repositórios atualizados a partir do workspace local.');
      setErrorMessage(null);
      await utils.projectRouter.queryProjectById.invalidate({ id: projectId });
      onChanged?.();
    },
    onError: (error) => setErrorMessage(error.message),
  });

  const updateMutation = trpc.projectRouter.updateProjectGitOrigins.useMutation({
    onSuccess: async () => {
      setManualName('');
      setManualUrl('');
      setStatusMessage('Repositório remoto adicionado.');
      setErrorMessage(null);
      await utils.projectRouter.queryProjectById.invalidate({ id: projectId });
      onChanged?.();
    },
    onError: (error) => setErrorMessage(error.message),
  });

  const cloneMutation = trpc.projectRouter.cloneProjectGitOrigins.useMutation({
    onSuccess: async (result) => {
      const clonedCount = result.cloned.length;
      const errorCount = result.errors.length;
      setStatusMessage(
        clonedCount > 0
          ? `${clonedCount} repositório(s) baixado(s)${errorCount > 0 ? `; ${errorCount} falhou(aram).` : '.'}`
          : 'Nenhum repositório foi baixado.',
      );
      setErrorMessage(result.errors[0]?.message ?? null);
      setPickerOpen(false);
      setCloneRefs(null);
      await utils.projectRouter.queryProjectById.invalidate({ id: projectId });
      onChanged?.();
    },
    onError: (error) => {
      setErrorMessage(error.message);
      setPickerOpen(false);
      setCloneRefs(null);
    },
  });

  const startClone = useCallback((refs: string[] | null) => {
    setCloneRefs(refs);
    setPickerOpen(true);
  }, []);

  const handleFolderSelect = useCallback(
    (parentPath: string) => {
      cloneMutation.mutate({
        projectId,
        parentPath,
        originRefs: cloneRefs ?? undefined,
        setWorkspace: true,
      });
    },
    [cloneMutation, cloneRefs, projectId],
  );

  const handleAddManual = useCallback(() => {
    const name = manualName.trim();
    const remoteUrl = manualUrl.trim();
    if (!name || !remoteUrl) return;
    updateMutation.mutate({ projectId, add: [{ name, remoteUrl }] });
  }, [manualName, manualUrl, projectId, updateMutation]);

  const handleRemove = useCallback(
    (ref: string) => {
      updateMutation.mutate({ projectId, removeRefs: [ref] });
    },
    [projectId, updateMutation],
  );

  return (
    <div role="region" style={blockStyle} aria-label="Repositórios remotos">
      <div style={rowStyle}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 700 }}>Repositórios remotos</div>
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>URLs compartilhadas com a equipe para download local via git clone.</div>
        </div>
        {canManage ? (
          <Button size="sm" variant="ghost" disabled={syncMutation.isPending} onClick={() => syncMutation.mutate({ projectId })}>
            <Icon name="Refresh" size="sm" /> Atualizar do workspace
          </Button>
        ) : null}
      </div>

      {origins.length === 0 ? (
        <InlineStatus compact>
          {canManage
            ? 'Nenhum origin detectado. Configure o workspace local ou adicione uma URL manualmente.'
            : 'Nenhum repositório remoto disponível neste pacote compartilhado.'}
        </InlineStatus>
      ) : (
        <>
          {origins.length > 1 ? (
            <Button size="sm" disabled={cloneMutation.isPending} onClick={() => startClone(null)}>
              <Icon name="Download" size="sm" /> Baixar todos
            </Button>
          ) : null}
          {origins.map((origin) => (
            <article key={origin.ref} style={itemStyle}>
              <div style={rowStyle}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{origin.name}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>{origin.remoteUrl}</div>
                  {origin.defaultBranch ? <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Branch: {origin.defaultBranch}</div> : null}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', alignSelf: 'center' }}>{origin.source === 'manual' ? 'manual' : 'auto'}</span>
                  <Button size="sm" disabled={cloneMutation.isPending} onClick={() => startClone([origin.ref])}>
                    <Icon name="Download" size="sm" /> Baixar
                  </Button>
                  {canManage && origin.source === 'manual' ? (
                    <Button size="sm" variant="ghost" disabled={updateMutation.isPending} onClick={() => handleRemove(origin.ref)}>
                      Remover
                    </Button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </>
      )}

      {canManage ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <input
            value={manualName}
            onChange={(event) => setManualName(event.target.value)}
            placeholder="Nome"
            style={inputStyle}
            aria-label="Nome do repositório"
          />
          <input
            value={manualUrl}
            onChange={(event) => setManualUrl(event.target.value)}
            placeholder="https://github.com/org/repo.git"
            style={{ ...inputStyle, flex: '2 1 280px' }}
            aria-label="URL do repositório"
          />
          <Button size="sm" disabled={!manualName.trim() || !manualUrl.trim() || updateMutation.isPending} onClick={handleAddManual}>
            Adicionar
          </Button>
        </div>
      ) : null}

      {statusMessage ? (
        <InlineStatus tone="success" compact>
          {statusMessage}
        </InlineStatus>
      ) : null}
      {errorMessage ? (
        <InlineStatus tone="error" compact>
          {errorMessage}
        </InlineStatus>
      ) : null}
      <InlineStatus compact role="note">
        Repositórios privados exigem credenciais Git já configuradas neste computador (SSH ou HTTPS).
      </InlineStatus>

      <FolderPickerDialog
        isOpen={pickerOpen}
        onCancel={() => {
          setPickerOpen(false);
          setCloneRefs(null);
        }}
        onSelect={handleFolderSelect}
      />
    </div>
  );
}

export function gitOriginsCount(localOrigins: ProjectGitOrigin[], remoteSnapshot: ProjectSnapshot | null): number {
  return resolveOrigins(localOrigins, remoteSnapshot).length;
}
