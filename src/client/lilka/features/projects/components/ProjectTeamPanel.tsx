import type { CSSProperties } from 'react';
import { useCallback, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { apiTrpc, trpc } from '@/client/lilka/service';
import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useProjectMembership } from '../hooks/useProjectMembership';
import { projectSyncOrchestrator } from '../sync/ProjectSyncOrchestrator';
import { useProjectSync } from '../sync/useProjectSync';
import { gitOriginsCount, ProjectGitOriginsSection } from './ProjectGitOriginsSection';
import { ProjectSyncConflictDialog } from './ProjectSyncConflictDialog';

const panelStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 };
const blockStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 };
const rowStyle: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', minWidth: 0 };
const inputStyle: CSSProperties = {
  flex: '1 1 240px',
  minWidth: 0,
  height: 30,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '0 10px',
  fontSize: 12.5,
};
const secretStyle: CSSProperties = {
  fontFamily: 'var(--lk-mono, ui-monospace, monospace)',
  fontSize: 12,
  padding: '9px 10px',
  borderRadius: 6,
  border: '1px solid var(--lk-border-strong)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  overflowWrap: 'anywhere',
};
const itemStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: 10,
  display: 'flex',
  flexDirection: 'column',
  gap: 7,
};

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'data indisponível' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function SnapshotCoverage({ snapshot, repoCount }: { snapshot: ProjectSnapshot | null; repoCount: number }) {
  const coverage = useMemo(() => {
    if (!snapshot) return [];
    return [
      ['Harness', snapshot.harness.agents.length + snapshot.harness.agencies.length],
      ['Conversas', snapshot.conversations.items.length],
      ['Tasks e histórico', snapshot.tasks.items.length],
      ['Repositórios', repoCount],
      ['Sessões Browser', snapshot.browserSessions.length],
      ['Gravações (metadados)', snapshot.recordings.length],
      ['Memórias', snapshot.memories.entries.length],
      ['Triggers em revisão', snapshot.triggers.length],
      ['Melhorias em revisão', snapshot.improvements.length],
    ] as const;
  }, [snapshot, repoCount]);
  if (!snapshot) return <InlineStatus compact>Carregando a cobertura do pacote compartilhado…</InlineStatus>;
  return (
    <fieldset style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: 0, padding: 0, border: 0 }}>
      <legend style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Conteúdo compartilhado</legend>
      {coverage.map(([label, count]: readonly [string, number]) => (
        <span key={label} style={{ padding: '3px 8px', borderRadius: 999, border: '1px solid var(--lk-border)', fontSize: 11, color: 'var(--lk-fg-2)' }}>
          {label}: {count}
        </span>
      ))}
    </fieldset>
  );
}

export interface ProjectTeamPanelProps {
  showJoinForm?: boolean;
  hideHeader?: boolean;
}

export function ProjectTeamPanel({ showJoinForm = true, hideHeader = false }: ProjectTeamPanelProps) {
  const { projectId, project, isShared, refetch: refetchProject } = useActiveProject();
  const { toast, showSuccess, showError, hideToast } = useToast();
  const utils = trpc.useUtils();
  const { syncState, hasConflict, conflicts, enableSharing, resolveConflicts, push, phase, lastError } = useProjectSync(projectId, { pullOnMount: false });
  const remoteId = syncState?.remoteId ?? null;
  const remoteProjectId = remoteId ?? '';
  const { isOwner } = useProjectMembership(remoteId, Boolean(remoteId));
  const remoteQuery = apiTrpc.projectRouter.queryProjectById.useQuery(remoteProjectId, { enabled: Boolean(remoteId), staleTime: 30_000 });
  const invitesQuery = apiTrpc.projectRouter.listProjectInvites.useQuery(remoteProjectId, { enabled: Boolean(remoteId && isOwner), staleTime: 15_000 });
  const membersQuery = apiTrpc.projectRouter.listProjectMembers.useQuery(remoteProjectId, { enabled: Boolean(remoteId && isOwner), staleTime: 15_000 });
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [inviteInput, setInviteInput] = useState('');
  const [isEnablingShare, setIsEnablingShare] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const remoteSnapshot = (remoteQuery.data?.snapshot ?? null) as ProjectSnapshot | null;
  const repoCount = gitOriginsCount(project?.gitOrigins ?? [], remoteSnapshot);
  const canManageOrigins = !isShared || isOwner;

  const createInvite = apiTrpc.projectRouter.createProjectInvite.useMutation();
  const rotateInvite = apiTrpc.projectRouter.rotateProjectInvite.useMutation();
  const revokeInvite = apiTrpc.projectRouter.revokeProjectInvite.useMutation();
  const setMemberRole = apiTrpc.projectRouter.setProjectMemberRole.useMutation();
  const removeMember = apiTrpc.projectRouter.removeProjectMember.useMutation();
  const invalidateRemote = useCallback(async () => {
    await Promise.all([invitesQuery.refetch(), membersQuery.refetch(), remoteQuery.refetch()]);
  }, [invitesQuery, membersQuery, remoteQuery]);

  const handleShareToggle = useCallback(
    async (next: boolean) => {
      if (!next || isShared) return;
      setIsEnablingShare(true);
      try {
        const result = await enableSharing();
        setInviteToken(result.inviteToken);
        showSuccess('Projeto compartilhado. Copie a senha antes de fechar esta área.');
        refetchProject();
      } catch (error) {
        showError(error instanceof Error ? error.message : 'Não foi possível compartilhar o projeto');
      } finally {
        setIsEnablingShare(false);
      }
    },
    [enableSharing, isShared, refetchProject, showError, showSuccess],
  );

  const revealNewInvite = useCallback(async () => {
    if (!remoteId) return;
    try {
      const created = await createInvite.mutateAsync(remoteId);
      setInviteToken(created.token);
      showSuccess('Nova senha criada. Ela só pode ser vista agora.');
      await invalidateRemote();
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Não foi possível criar a senha');
    }
  }, [createInvite, invalidateRemote, remoteId, showError, showSuccess]);
  const copyToken = useCallback(async () => {
    if (!inviteToken) return;
    try {
      await navigator.clipboard.writeText(inviteToken);
      showSuccess('Senha copiada.');
    } catch {
      showError('Não foi possível copiar a senha.');
    }
  }, [inviteToken, showError, showSuccess]);
  const join = useCallback(async () => {
    const token = inviteInput.trim();
    if (!token) return;
    setIsJoining(true);
    try {
      await projectSyncOrchestrator.joinByInvite(token);
      await utils.projectRouter.queryProjects.invalidate();
      setInviteInput('');
      showSuccess('Projeto adicionado e pronto para sincronizar.');
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Senha inválida, expirada ou revogada.');
    } finally {
      setIsJoining(false);
    }
  }, [inviteInput, showError, showSuccess, utils.projectRouter]);
  const resolve = useCallback(
    async (resolutions: Record<string, 'local' | 'remote'>) => {
      setIsResolving(true);
      setResolveError(null);
      try {
        const result = await resolveConflicts(resolutions);
        if (result.status !== 'ok') {
          setResolveError(result.status === 'error' ? result.message : 'Ainda há conflitos para revisar.');
          return;
        }
        showSuccess('Conflitos resolvidos e sincronizados.');
        refetchProject();
      } catch (error) {
        setResolveError(error instanceof Error ? error.message : 'Falha ao resolver conflitos.');
      } finally {
        setIsResolving(false);
      }
    },
    [refetchProject, resolveConflicts, showSuccess],
  );

  return (
    <>
      <section style={panelStyle} aria-label="Equipe e sincronização">
        {!hideHeader && <div style={{ fontSize: 13, fontWeight: 700 }}>Equipe do projeto</div>}
        <div style={rowStyle}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Compartilhar o Harness</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
              {isShared ? 'A cópia remota está ativa e sincronizável.' : 'Publica o contexto de trabalho para a equipe.'}
            </div>
          </div>
          <Toggle on={isShared} disabled={isShared || isEnablingShare} onChange={handleShareToggle} ariaLabel="Compartilhar projeto com a equipe" />
        </div>
        {isShared ? (
          <>
            <SnapshotCoverage snapshot={remoteSnapshot} repoCount={repoCount} />
            <ProjectGitOriginsSection
              projectId={projectId}
              localOrigins={project?.gitOrigins ?? []}
              remoteSnapshot={remoteSnapshot}
              canManage={canManageOrigins}
              onChanged={refetchProject}
            />
            <InlineStatus compact role="note">
              Compartilhamos prompts, Commands, skills seguras, histórico, tasks, sessões Browser, metadados de gravações, memórias e configurações. Providers,
              API keys, conexões OAuth, sessões Browser autenticadas e arquivos locais nunca saem deste computador. Triggers e melhorias chegam em revisão e não
              são ativados automaticamente.
            </InlineStatus>
            {remoteSnapshot?.harness.agents.some((agent) => agent.modelRequirement) ? (
              <InlineStatus tone="info" compact>
                O pacote define requisitos de modelo. Cada computador escolhe seu provider e modelo local compatível no Harness.
              </InlineStatus>
            ) : null}
          </>
        ) : (
          <ProjectGitOriginsSection
            projectId={projectId}
            localOrigins={project?.gitOrigins ?? []}
            remoteSnapshot={remoteSnapshot}
            canManage
            onChanged={refetchProject}
          />
        )}

        {inviteToken ? (
          <div style={blockStyle} aria-live="polite">
            <div style={{ fontSize: 12, fontWeight: 700 }}>Senha de compartilhamento, visível apenas agora</div>
            <div style={secretStyle}>{inviteToken}</div>
            <div style={rowStyle}>
              <Button size="sm" onClick={() => void copyToken()}>
                <Icon name="Copy" size="sm" /> Copiar senha
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setInviteToken(null)}>
                Ocultar senha
              </Button>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
              Quem receber esta senha entra como editor. Ela expira conforme a data mostrada na lista de convites.
            </div>
          </div>
        ) : null}

        {showJoinForm ? (
          <div style={blockStyle}>
            <div style={{ fontSize: 12, fontWeight: 700 }}>Entrar em um projeto compartilhado</div>
            <div style={rowStyle}>
              <input
                value={inviteInput}
                onChange={(event) => setInviteInput(event.target.value)}
                placeholder="Cole a senha de compartilhamento"
                style={inputStyle}
                aria-label="Senha de compartilhamento"
              />
              <Button size="sm" disabled={!inviteInput.trim() || isJoining} onClick={() => void join()}>
                {isJoining ? 'Entrando…' : 'Entrar no projeto'}
              </Button>
            </div>
          </div>
        ) : null}

        {isShared && isOwner ? (
          <div style={blockStyle}>
            <div style={rowStyle}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700 }}>Convites ativos</div>
                <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Somente o owner pode criar, revogar ou girar senhas.</div>
              </div>
              <Button size="sm" onClick={() => void revealNewInvite()} disabled={createInvite.isPending}>
                <Icon name="Plus" size="sm" /> Criar senha
              </Button>
            </div>
            {invitesQuery.isLoading ? (
              <InlineStatus compact>Carregando convites…</InlineStatus>
            ) : invitesQuery.isError ? (
              <InlineStatus tone="error" compact>
                Não foi possível carregar os convites. Atualize antes de alterar acessos.
              </InlineStatus>
            ) : (invitesQuery.data ?? []).length === 0 ? (
              <EmptyState icon="User" title="Nenhuma senha ativa" description="Crie uma senha temporária para convidar uma pessoa." density="inline" />
            ) : (
              <div style={blockStyle}>
                {(invitesQuery.data ?? []).map((invite) => (
                  <div key={invite.id} style={itemStyle}>
                    <div style={rowStyle}>
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 600 }}>{invite.revokedAt ? 'Senha revogada' : 'Editor'}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Expira em {formatDate(invite.expiresAt)}</div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {!invite.revokedAt ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={rotateInvite.isPending}
                            onClick={() =>
                              void rotateInvite
                                .mutateAsync({ projectId: remoteProjectId, inviteId: invite.id })
                                .then((result) => {
                                  setInviteToken(result.token);
                                  void invalidateRemote();
                                })
                                .catch((e: unknown) => showError(e instanceof Error ? e.message : 'Não foi possível girar a senha'))
                            }
                          >
                            Girar
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={Boolean(invite.revokedAt) || revokeInvite.isPending}
                          onClick={() =>
                            void revokeInvite
                              .mutateAsync({ projectId: remoteProjectId, inviteId: invite.id })
                              .then(() => invalidateRemote())
                              .catch((e: unknown) => showError(e instanceof Error ? e.message : 'Não foi possível revogar a senha'))
                          }
                        >
                          Revogar
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {isShared && isOwner ? (
          <div style={blockStyle}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700 }}>Membros</div>
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Admin pode aprovar melhorias automaticamente. Editor colabora. Viewer só lê.</div>
            </div>
            {membersQuery.isLoading ? (
              <InlineStatus compact>Carregando membros…</InlineStatus>
            ) : membersQuery.isError ? (
              <InlineStatus tone="error" compact>
                Não foi possível carregar os membros. Atualize antes de alterar permissões.
              </InlineStatus>
            ) : (
              <div style={blockStyle}>
                {(membersQuery.data ?? []).map((member) => (
                  <div key={member.id} style={itemStyle}>
                    <div style={rowStyle}>
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 600 }}>{member.displayName}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{member.email}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Entrou em {formatDate(member.joinedAt)}</div>
                      </div>
                      {member.role === 'owner' ? (
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            color: 'var(--lk-fg-3)',
                            padding: '4px 8px',
                            borderRadius: 4,
                            background: 'var(--lk-accent-soft)',
                          }}
                        >
                          Owner
                        </span>
                      ) : (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          <select
                            aria-label={`Papel de ${member.userId}`}
                            value={member.role}
                            onChange={(event) =>
                              void setMemberRole
                                .mutateAsync({ projectId: remoteProjectId, userId: member.userId, role: event.target.value as 'admin' | 'editor' | 'viewer' })
                                .then(() => membersQuery.refetch())
                                .catch((e: unknown) => showError(e instanceof Error ? e.message : 'Não foi possível atualizar o papel'))
                            }
                            style={{ ...inputStyle, flex: '0 0 auto', width: 96 }}
                          >
                            <option value="admin">Admin</option>
                            <option value="editor">Editor</option>
                            <option value="viewer">Viewer</option>
                          </select>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void removeMember
                                .mutateAsync({ projectId: remoteProjectId, userId: member.userId })
                                .then(() => membersQuery.refetch())
                                .catch((e: unknown) => showError(e instanceof Error ? e.message : 'Não foi possível remover o membro'))
                            }
                          >
                            Remover
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {hasConflict ? (
          <InlineStatus tone="warning" compact role="alert">
            Há conflitos de sincronização. Escolha a versão correta antes do próximo envio.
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
        {phase === 'pulling' ? <InlineStatus compact>Buscando alterações da equipe…</InlineStatus> : null}
      </section>
      <ProjectSyncConflictDialog
        isOpen={hasConflict}
        conflicts={conflicts}
        isPending={isResolving}
        errorMessage={resolveError}
        onConfirm={(resolutions) => void resolve(resolutions)}
        onCancel={() => setResolveError(null)}
      />
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </>
  );
}
