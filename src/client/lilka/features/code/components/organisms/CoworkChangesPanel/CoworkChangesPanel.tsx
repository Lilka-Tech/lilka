import { type CSSProperties, useCallback, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ChangesPanel } from '@/client/lilka/features/chat/components/ChangesPanel';
import { useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { useCoworkWorkspace } from '@/client/lilka/features/code/contexts/CoworkWorkspaceContext';
import { useCoworkChangeReview } from '@/client/lilka/features/code/hooks/useCoworkChangeReview';
import type { ProjectFileConflict, ProjectFileOverlayEntry, ProjectScopeSummary } from '@/client/lilka/features/code/hooks/useProjectFileOverlay';
import { formatScopePanelTitle } from '@/client/lilka/features/code/utils/coworkPendingScopes';
import type { FileChangeStatus } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

const panelHostStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 12px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
};

const scopeCardStyle: CSSProperties = {
  borderBottom: '1px solid var(--lk-border)',
};

const scopeHeaderButtonStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  border: 0,
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
  textAlign: 'left',
  font: 'inherit',
};

const conflictBoxStyle: CSSProperties = {
  margin: '8px 12px 0',
  padding: '10px',
  borderRadius: 8,
  border: '1px solid color-mix(in oklab, var(--lk-warning) 35%, var(--lk-border))',
  background: 'color-mix(in oklab, var(--lk-warning) 8%, transparent)',
};

const conflictsSectionStyle: CSSProperties = {
  marginTop: 'auto',
  flexShrink: 0,
  maxHeight: '45%',
  overflowY: 'auto',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
};

const fileListStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  padding: '0 8px 10px 28px',
};

const fileRowStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 8px',
  border: 0,
  borderRadius: 6,
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
  textAlign: 'left',
  font: 'inherit',
  fontSize: 11.5,
};

const activeFileRowStyle: CSSProperties = {
  background: 'color-mix(in oklab, var(--lk-accent) 8%, transparent)',
};

const statusPillStyle: CSSProperties = {
  flexShrink: 0,
  fontSize: 9.5,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  padding: '2px 6px',
  borderRadius: 999,
  background: 'color-mix(in oklab, var(--lk-accent) 12%, transparent)',
  color: 'var(--lk-accent)',
};

function statusLabel(status: FileChangeStatus): string {
  if (status === 'added') return 'ADDED';
  if (status === 'deleted') return 'DELETED';
  if (status === 'renamed') return 'RENAMED';
  return 'MODIFIED';
}

export interface CoworkChangesPanelProps {
  pendingScopes: ProjectScopeSummary[];
  conflicts: ProjectFileConflict[];
  overlayEntries: ProjectFileOverlayEntry[];
}

export function CoworkChangesPanel({ pendingScopes, conflicts, overlayEntries }: CoworkChangesPanelProps) {
  const cowork = useCoworkWorkspace();
  const { openFile } = useEditor();
  const [expandedScopeIds, setExpandedScopeIds] = useState<Set<string>>(() => new Set());
  const { comments, handleIntegrate, integratingScopeId, integrationNotice, clearIntegrationNotice } = useCoworkChangeReview(pendingScopes);

  const conflictPaths = useMemo(() => new Set(conflicts.map((conflict) => conflict.normalizedPath)), [conflicts]);

  const filesByScopeId = useMemo(() => {
    const map = new Map<string, ProjectFileOverlayEntry[]>();
    for (const entry of overlayEntries) {
      const bucket = map.get(entry.scopeId) ?? [];
      bucket.push(entry);
      map.set(entry.scopeId, bucket);
    }
    for (const bucket of map.values()) {
      bucket.sort((left, right) => left.normalizedPath.localeCompare(right.normalizedPath));
    }
    return map;
  }, [overlayEntries]);

  const openChangeFile = useCallback(
    (entry: ProjectFileOverlayEntry) => {
      if (!cowork) return;
      cowork.registerFileBinding({
        displayAbsolutePath: entry.displayAbsolutePath,
        worktreeAbsolutePath: entry.worktreeAbsolutePath,
        scopeId: entry.scopeId,
        scopeLabel: entry.scopeLabel,
        ownerKind: entry.ownerKind,
        normalizedPath: entry.normalizedPath,
      });
      cowork.setActiveScopeId(entry.scopeId);
      cowork.focusChangeFile(entry.normalizedPath);
      openFile(entry.displayAbsolutePath);
    },
    [cowork, openFile],
  );

  const toggleScope = useCallback(
    (scopeId: string) => {
      setExpandedScopeIds((current) => {
        const next = new Set(current);
        if (next.has(scopeId)) next.delete(scopeId);
        else next.add(scopeId);
        return next;
      });
      cowork?.setActiveScopeId(scopeId);
    },
    [cowork],
  );

  if (!cowork) return null;

  return (
    <div style={panelHostStyle}>
      {integrationNotice ? (
        <div
          style={{
            margin: '8px 12px 0',
            padding: '8px 10px',
            borderRadius: 8,
            border: '1px solid var(--lk-border)',
            background: 'var(--lk-bg)',
            fontSize: 11.5,
            color: 'var(--lk-fg-2)',
          }}
        >
          {integrationNotice}
          <button type="button" className="lk-btn lk-ghost lk-sm" style={{ marginLeft: 8 }} onClick={clearIntegrationNotice}>
            Fechar
          </button>
        </div>
      ) : null}

      {/* Alterações por chat/task — top */}
      <div style={sectionHeaderStyle}>
        <Icon name="GitBranch" size="sm" />
        <strong style={{ fontSize: 12 }}>Alterações por chat/task</strong>
        <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--lk-fg-3)' }}>{pendingScopes.length} workspace(s)</span>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        {pendingScopes.length === 0 ? (
          <ChangesPanel
            changes={[]}
            isLoading={false}
            error={null}
            comments={comments}
            onAddComment={() => undefined}
            onRemoveComment={() => undefined}
            showHeader={false}
            emptyTitle="Nenhum workspace pendente"
            emptyDescription="Quando um agente alterar arquivos, a lista aparecerá aqui agrupada por chat ou task. Clique em um arquivo para revisar o diff no editor principal."
          />
        ) : (
          pendingScopes.map((scope) => {
            const expanded = expandedScopeIds.has(scope.id) || cowork.activeScopeId === scope.id;
            const scopeFiles = filesByScopeId.get(scope.id) ?? [];
            const fileCount = scopeFiles.length || scope.fileCount || 0;
            return (
              <div key={scope.id} style={scopeCardStyle}>
                <div style={{ display: 'flex', alignItems: 'stretch', gap: 8, paddingRight: 8 }}>
                  <button type="button" style={scopeHeaderButtonStyle} onClick={() => toggleScope(scope.id)}>
                    <Icon name="ChevR" size="sm" style={{ width: 10, height: 10, color: 'var(--lk-fg-4)', transform: expanded ? 'rotate(90deg)' : undefined }} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 12, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {formatScopePanelTitle(scope)}
                      </span>
                      <span style={{ display: 'block', fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                        {scope.owner.kind === 'agency_task' ? 'Task' : 'Chat'} · {fileCount} arquivo(s) · {scope.status}
                      </span>
                    </span>
                  </button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={integratingScopeId === scope.id}
                    title={
                      scope.pendingFeedback
                        ? 'Há comentários de review pendentes; a integração pode ser rejeitada até resolvê-los.'
                        : integratingScopeId === scope.id
                          ? 'Integrando…'
                          : 'Integrar ao código original'
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      handleIntegrate(scope.id);
                    }}
                    style={{ alignSelf: 'center', flexShrink: 0, opacity: integratingScopeId && integratingScopeId !== scope.id ? 0.55 : 1 }}
                  >
                    {integratingScopeId === scope.id ? 'Integrando…' : 'Integrar'}
                  </Button>
                </div>
                {expanded ? (
                  <div style={fileListStyle}>
                    {scopeFiles.length === 0 ? (
                      <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', padding: '4px 8px' }}>Nenhum arquivo neste escopo.</span>
                    ) : (
                      scopeFiles.map((entry) => {
                        const isActive = cowork.focusedFilePath === entry.normalizedPath && cowork.activeScopeId === scope.id;
                        return (
                          <button
                            key={`${entry.scopeId}:${entry.normalizedPath}`}
                            type="button"
                            style={{ ...fileRowStyle, ...(isActive ? activeFileRowStyle : {}) }}
                            title={entry.normalizedPath}
                            onClick={() => openChangeFile(entry)}
                          >
                            <span style={statusPillStyle}>{statusLabel(entry.status)}</span>
                            <span
                              style={{
                                flex: 1,
                                minWidth: 0,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                fontFamily: 'var(--lk-ff-mono)',
                              }}
                            >
                              {entry.normalizedPath}
                            </span>
                            {conflictPaths.has(entry.normalizedPath) ? (
                              <Icon name="Zap" size="sm" style={{ flexShrink: 0, color: 'var(--lk-warning)' }} aria-label="Conflito entre workspaces" />
                            ) : null}
                          </button>
                        );
                      })
                    )}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {/* Conflitos — bottom */}
      {conflicts.length > 0 ? (
        <div style={conflictsSectionStyle}>
          <div style={sectionHeaderStyle}>
            <Icon name="Zap" size="sm" style={{ color: 'var(--lk-warning)' }} />
            <strong style={{ fontSize: 12 }}>Conflitos entre workspaces</strong>
          </div>
          <div style={{ padding: '0 12px 8px', fontSize: 10.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
            Dois chats tocaram o mesmo caminho em workspaces separados. Isso é overlap entre chats, não conflito com o repositório original — você ainda pode integrar cada chat. Abra o diff comparativo e use "Usar esta versão" para alinhar os workspaces antes de integrar.
          </div>
          {conflicts.map((conflict) => (
            <div key={conflict.normalizedPath} style={conflictBoxStyle}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 11.5, fontWeight: 650, fontFamily: 'var(--lk-ff-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {conflict.normalizedPath}
                </div>
                <span style={{ flexShrink: 0, fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{conflict.entries.length} versões</span>
              </div>
              <button
                type="button"
                style={{
                  ...fileRowStyle,
                  ...(cowork.focusedFilePath === conflict.normalizedPath ? activeFileRowStyle : {}),
                }}
                onClick={() => {
                  const entry = conflict.entries[0];
                  if (!entry) return;
                  openChangeFile(entry);
                }}
              >
                <Icon name="Eye" size="sm" style={{ flexShrink: 0, color: 'var(--lk-warning)' }} />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  Abrir diff comparativo no editor
                </span>
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
