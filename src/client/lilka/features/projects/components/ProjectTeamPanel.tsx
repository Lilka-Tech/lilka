import type { CSSProperties } from 'react';
import { useCallback, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { apiTrpc, trpc } from '@/client/lilka/service';
import type { ProjectSnapshotV1 } from '@/server/shared/schemas/project-snapshot.schema';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { projectSyncOrchestrator } from '../sync/ProjectSyncOrchestrator';
import { useProjectSync } from '../sync/useProjectSync';
import { ProjectSyncConflictDialog } from './ProjectSyncConflictDialog';

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  minWidth: 0,
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
  minWidth: 0,
};

const inputStyle: CSSProperties = {
  flex: '1 1 200px',
  minWidth: 0,
  height: 34,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '0 10px',
  fontSize: 12.5,
};

const codeStyle: CSSProperties = {
  fontFamily: 'var(--lk-mono, ui-monospace, monospace)',
  fontSize: 12,
  padding: '8px 10px',
  borderRadius: 6,
  border: '1px dashed var(--lk-border)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  wordBreak: 'break-all',
};

type UnresolvedRef = {
  ref: string;
  label: string;
  type: 'agent' | 'agency';
};

function findUnresolvedRefs(snapshot: ProjectSnapshotV1 | null, linkedAgentNames: Set<string>, linkedAgencyNames: Set<string>): UnresolvedRef[] {
  if (!snapshot) return [];

  const unresolved: UnresolvedRef[] = [];

  for (const agent of snapshot.harness.agents) {
    if (!linkedAgentNames.has(agent.name)) {
      unresolved.push({ ref: agent.ref, label: agent.name, type: 'agent' });
    }
  }

  for (const agency of snapshot.harness.agencies) {
    if (!linkedAgencyNames.has(agency.name)) {
      unresolved.push({ ref: agency.ref, label: agency.name, type: 'agency' });
    }
  }

  return unresolved;
}

export interface ProjectTeamPanelProps {
  showJoinForm?: boolean;
  hideHeader?: boolean;
}

export function ProjectTeamPanel({ showJoinForm = true, hideHeader = false }: ProjectTeamPanelProps) {
  const { projectId, scope, isShared, refetch: refetchProject } = useActiveProject();
  const { toast, showSuccess, showError, hideToast } = useToast();
  const utils = trpc.useUtils();

  const { syncState, hasConflict, conflicts, enableSharing, resolveConflicts, push, phase, lastError } = useProjectSync(projectId, { pullOnMount: false });

  const remoteId = syncState?.remoteId ?? null;
  const remoteQuery = apiTrpc.projectRouter.queryProjectById.useQuery(remoteId ?? '', {
    enabled: Boolean(remoteId),
    staleTime: 30_000,
  });

  const [inviteInput, setInviteInput] = useState('');
  const [isEnablingShare, setIsEnablingShare] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  const linkedAgentNames = useMemo(() => new Set((scope?.linkedAgents ?? []).map((agent) => agent.name)), [scope?.linkedAgents]);
  const linkedAgencyNames = useMemo(() => new Set((scope?.linkedAgencies ?? []).map((agency) => agency.name)), [scope?.linkedAgencies]);

  const remoteSnapshot = (remoteQuery.data?.snapshot ?? null) as ProjectSnapshotV1 | null;
  const unresolvedRefs = useMemo(
    () => findUnresolvedRefs(remoteSnapshot, linkedAgentNames, linkedAgencyNames),
    [linkedAgencyNames, linkedAgentNames, remoteSnapshot],
  );

  const memoriesPreview = remoteSnapshot?.memories.entries.slice(0, 5) ?? [];
  const remoteConversations = remoteSnapshot?.conversations.items.slice(0, 8) ?? [];

  const handleShareToggle = useCallback(
    async (next: boolean) => {
      if (!next || isShared) return;
      setIsEnablingShare(true);
      try {
        const result = await enableSharing();
        showSuccess('Projeto compartilhado com a equipe');
        refetchProject();
        if (result.inviteCode) {
          showSuccess(`Código de convite: ${result.inviteCode}`);
        }
      } catch (error) {
        showError(error instanceof Error ? error.message : 'Não foi possível compartilhar o projeto');
      } finally {
        setIsEnablingShare(false);
      }
    },
    [enableSharing, isShared, refetchProject, showError, showSuccess],
  );

  const handleCopyInvite = useCallback(async () => {
    const code = remoteQuery.data?.inviteCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      showSuccess('Código copiado');
    } catch {
      showError('Não foi possível copiar o código');
    }
  }, [remoteQuery.data?.inviteCode, showError, showSuccess]);

  const handleJoinByInvite = useCallback(async () => {
    const code = inviteInput.trim();
    if (!code) return;
    setIsJoining(true);
    try {
      await projectSyncOrchestrator.joinByInvite(code);
      await utils.projectRouter.queryProjects.invalidate();
      showSuccess('Projeto adicionado via convite');
      setInviteInput('');
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Convite inválido ou expirado');
    } finally {
      setIsJoining(false);
    }
  }, [inviteInput, showError, showSuccess, utils.projectRouter]);

  const handleResolveConflicts = useCallback(
    async (resolutions: Record<string, 'local' | 'remote'>) => {
      setIsResolving(true);
      setResolveError(null);
      try {
        const result = await resolveConflicts(resolutions);
        if (result.status === 'error') {
          setResolveError(result.message);
          return;
        }
        if (result.status === 'conflict') {
          setResolveError('Ainda existem conflitos após a resolução. Tente enviar novamente.');
          return;
        }
        showSuccess('Conflitos resolvidos e projeto sincronizado');
        refetchProject();
      } catch (error) {
        setResolveError(error instanceof Error ? error.message : 'Falha ao resolver conflitos');
      } finally {
        setIsResolving(false);
      }
    },
    [refetchProject, resolveConflicts, showSuccess],
  );

  return (
    <>
      <section style={cardStyle} aria-label="Equipe e sincronização">
        {hideHeader ? null : <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--lk-fg)' }}>Equipe do projeto</div>}

        <div style={rowStyle}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Compartilhar com a equipe</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
              {isShared ? 'Este projeto está sincronizado com o servidor remoto.' : 'Publique o harness para colaborar com outras pessoas.'}
            </div>
          </div>
          <Toggle on={isShared} disabled={isShared || isEnablingShare} onChange={handleShareToggle} ariaLabel="Compartilhar projeto com a equipe" />
        </div>

        {isShared && remoteQuery.data?.inviteCode ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' }}>Código de convite</div>
            <div style={codeStyle}>{remoteQuery.data.inviteCode}</div>
            <Button size="sm" variant="ghost" onClick={() => void handleCopyInvite()}>
              <Icon name="Copy" size="sm" /> Copiar código
            </Button>
          </div>
        ) : null}

        {showJoinForm ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' }}>Entrar com convite</div>
            <div style={rowStyle}>
              <input
                value={inviteInput}
                onChange={(event) => setInviteInput(event.target.value)}
                placeholder="Cole o código de convite"
                style={inputStyle}
                aria-label="Código de convite"
              />
              <Button size="sm" disabled={!inviteInput.trim() || isJoining} onClick={() => void handleJoinByInvite()}>
                {isJoining ? 'Entrando...' : 'Entrar'}
              </Button>
            </div>
          </div>
        ) : null}

        {hasConflict ? (
          <InlineStatus tone="warning" compact role="alert">
            Existem conflitos de sincronização. Resolva para continuar enviando alterações.
            <Button size="sm" variant="ghost" onClick={() => void push()} style={{ marginLeft: 8 }}>
              Revisar
            </Button>
          </InlineStatus>
        ) : null}

        {lastError ? (
          <InlineStatus tone="error" compact role="alert">
            {lastError}
          </InlineStatus>
        ) : null}

        {phase === 'pulling' ? <InlineStatus compact>Buscando alterações da equipe...</InlineStatus> : null}

        {unresolvedRefs.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-warn)' }}>Referências não resolvidas</div>
            <InlineStatus compact role="note">
              Estes itens existem no snapshot remoto, mas ainda não foram vinculados localmente. Crie ou renomeie agentes/agências com o mesmo nome.
            </InlineStatus>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--lk-fg-2)' }}>
              {unresolvedRefs.map((item) => (
                <li key={item.ref}>
                  {item.type === 'agent' ? 'Agente' : 'Agência'}: {item.label} <span style={{ color: 'var(--lk-fg-4)' }}>({item.ref})</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {isShared ? (
        <section style={cardStyle} aria-label="Memórias remotas">
          <div style={{ fontSize: 13, fontWeight: 700 }}>Prévia de memórias (remoto)</div>
          {remoteQuery.isLoading ? <InlineStatus compact>Carregando snapshot remoto...</InlineStatus> : null}
          {memoriesPreview.length === 0 ? (
            <InlineStatus compact role="note">
              Nenhuma memória no snapshot remoto.
            </InlineStatus>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {memoriesPreview.map((memory) => (
                <div key={memory.ref} style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10, background: 'var(--lk-bg-2)' }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{memory.title}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 4, whiteSpace: 'pre-wrap' }}>{memory.content}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {isShared ? (
        <section style={cardStyle} aria-label="Conversas remotas">
          <div style={{ fontSize: 13, fontWeight: 700 }}>Conversas da equipe (remoto)</div>
          {remoteConversations.length === 0 ? (
            <InlineStatus compact role="note">
              Nenhuma conversa sincronizada ainda.
            </InlineStatus>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {remoteConversations.map((conversation) => (
                <div key={conversation.ref} style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10, background: 'var(--lk-bg-2)' }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{conversation.title}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>
                    {conversation.surface} · {conversation.messages.length} mensagens
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <ProjectSyncConflictDialog
        isOpen={hasConflict}
        conflicts={conflicts}
        isPending={isResolving}
        errorMessage={resolveError}
        onConfirm={(resolutions) => void handleResolveConflicts(resolutions)}
        onCancel={() => setResolveError(null)}
      />

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </>
  );
}
