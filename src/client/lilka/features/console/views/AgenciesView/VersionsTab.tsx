import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

type VersionItem = {
  id: string;
  isCurrent?: boolean;
  versionLabel?: string | null;
  message?: string | null;
  authorName?: string | null;
  runCount?: number | null;
  createdAt: string;
};

export interface VersionsTabProps {
  agencyId: string;
}

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  padding: 'clamp(16px, 3vw, 32px)',
  overflowY: 'auto',
  background: 'var(--lk-bg-2)',
  position: 'relative',
};

const timelineContainerStyle: CSSProperties = {
  maxWidth: 760,
  margin: '0 auto',
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 0,
};

const itemRowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '20px minmax(0, 1fr)',
  gap: 14,
  padding: '14px 0',
  borderBottom: '1px solid var(--lk-divider)',
};

const timelineMarkerStyle: CSSProperties = {
  width: 20,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
};

const itemContentStyle: CSSProperties = {
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};

const itemHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  minWidth: 0,
};

const labelStyle: CSSProperties = {
  minWidth: 0,
  maxWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontWeight: 600,
  fontSize: 13,
};

const metaStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  overflowWrap: 'anywhere',
};

const messageStyle: CSSProperties = {
  fontSize: 12.5,
  lineHeight: 1.45,
  color: 'var(--lk-fg-2)',
  overflowWrap: 'anywhere',
};

const actionRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 6,
  flexWrap: 'wrap',
  marginLeft: 'auto',
  minWidth: 0,
};

const stateShellStyle: CSSProperties = {
  minHeight: 260,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const statusStackStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  marginBottom: 12,
};

/**
 * VersionsTab — vertical timeline of `agencyVersionRouter.queryVersionsByAgency`.
 * Each item exposes:
 *   - Diff  → opens a drawer showing `diffVersions` against the current head.
 *   - Reverter → mutates via `revertToVersion` (with a browser confirm).
 *
 * Diff payload shape is from `AgencyVersionDto.DiffResponse`: additions +
 * removals + modifications + metadataChanges.
 */
export function VersionsTab({ agencyId }: VersionsTabProps) {
  const utils = trpc.useUtils();
  const versionsQuery = trpc.agencyVersionRouter.queryVersionsByAgency.useQuery({ agencyId });
  const [diffTarget, setDiffTarget] = useState<string | null>(null);

  // biome-ignore lint/suspicious/noExplicitAny: revertToVersion is not present in the generated tRPC router types
  const revertMutation = (trpc.agencyVersionRouter as any).revertToVersion.useMutation({
    onSuccess: () => {
      utils.agencyVersionRouter.queryVersionsByAgency.invalidate({ agencyId });
      utils.agencyRouter.queryAgencyById.invalidate({ id: agencyId });
      utils.stepRouter.queryStepsByAgency.invalidate(agencyId);
    },
  });

  const versions = (versionsQuery.data ?? []) as unknown as VersionItem[];
  const current = versions.find((v) => v.isCurrent) ?? versions[0];
  const isInitialLoading = versionsQuery.isLoading && versions.length === 0;
  const isInitialError = versionsQuery.isError && versions.length === 0;

  const handleRevert = (versionId: string, versionLabel: string) => {
    if (typeof window === 'undefined') return;
    const safeLabel = formatVersionLabel(versionLabel);
    if (window.confirm(`Reverter para ${safeLabel}? Uma nova versão será criada com o snapshot selecionado.`)) {
      revertMutation.mutate({ versionId });
    }
  };

  return (
    <div style={rootStyle}>
      <div style={timelineContainerStyle}>
        <div style={statusStackStyle}>
          {revertMutation.isPending ? (
            <InlineStatus compact icon="Refresh">
              Revertendo a agência para a versão selecionada. Uma nova versão será criada quando o snapshot for aplicado.
            </InlineStatus>
          ) : null}
          {revertMutation.isError ? (
            <InlineStatus tone="error" compact>
              {revertMutation.error?.message ?? 'Não foi possível reverter para esta versão. Tente novamente depois de atualizar a timeline.'}
            </InlineStatus>
          ) : null}
          {versionsQuery.isError && versions.length > 0 ? (
            <InlineStatus tone="error" compact>
              A timeline não foi atualizada. Os itens abaixo usam os dados carregados anteriormente.
            </InlineStatus>
          ) : null}
        </div>

        {isInitialLoading ? (
          <div style={stateShellStyle}>
            <EmptyState
              icon="Refresh"
              title="Carregando versões"
              description="A timeline vai mostrar snapshots publicados, runs vinculados e ações de comparação ou reversão."
              density="fill"
              role="status"
            />
          </div>
        ) : isInitialError ? (
          <div style={stateShellStyle}>
            <EmptyState
              icon="X"
              title="Não foi possível carregar versões"
              description={versionsQuery.error?.message ?? 'Atualize a timeline antes de comparar ou reverter snapshots desta agência.'}
              tone="error"
              density="fill"
              role="alert"
              actions={[{ label: 'Tentar novamente', onClick: () => void versionsQuery.refetch() }]}
            />
          </div>
        ) : versions.length === 0 ? (
          <div style={stateShellStyle}>
            <EmptyState
              icon="Git"
              title="Nenhuma versão publicada"
              description="Publique a primeira versão no topo da agência para guardar um snapshot e liberar comparação de diffs."
              density="fill"
            />
          </div>
        ) : (
          versions.map((v, i) => {
            const isCurrent = v.isCurrent;
            const versionLabel = formatVersionLabel(v.versionLabel);
            const message = formatVersionMessage(v.message);
            const author = formatAuthorName(v.authorName);
            return (
              <div key={v.id} style={itemRowStyle}>
                <div style={timelineMarkerStyle} aria-hidden="true">
                  <div
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 999,
                      background: isCurrent ? 'var(--lk-accent)' : 'var(--lk-fg-4)',
                      boxShadow: isCurrent ? '0 0 0 4px var(--lk-accent-ring)' : 'none',
                    }}
                  />
                  {i < versions.length - 1 && <div style={{ flex: 1, width: 1, background: 'var(--lk-border)', marginTop: 4 }} />}
                </div>
                <div style={itemContentStyle}>
                  <div style={itemHeaderStyle}>
                    <span className="lk-mono" style={labelStyle} title={versionLabel}>
                      {versionLabel}
                    </span>
                    {isCurrent && <Chip tone="accent">atual</Chip>}
                    <div style={actionRowStyle}>
                      <span className="lk-mono" style={metaStyle}>
                        {formatRunCount(v.runCount)}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<Icon name="Eye" size="sm" />}
                        onClick={() => setDiffTarget(v.id)}
                        disabled={!current || current.id === v.id}
                      >
                        Ver diff
                      </Button>
                      {!isCurrent && (
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<Icon name="Refresh" size="sm" />}
                          onClick={() => handleRevert(v.id, versionLabel)}
                          disabled={revertMutation.isPending}
                        >
                          Reverter
                        </Button>
                      )}
                    </div>
                  </div>
                  <div style={messageStyle}>{message}</div>
                  <div style={metaStyle}>
                    {author} · {toRelative(v.createdAt)}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
      {diffTarget && current && <DiffDrawer fromVersionId={diffTarget} toVersionId={current.id} onClose={() => setDiffTarget(null)} />}
    </div>
  );
}

function formatVersionLabel(label?: string | null): string {
  const value = typeof label === 'string' ? label.trim() : '';
  return value || 'Versão sem label';
}

function formatVersionMessage(message?: string | null): string {
  const value = typeof message === 'string' ? message.trim() : '';
  return value || 'Snapshot publicado sem mensagem.';
}

function formatAuthorName(authorName?: string | null): string {
  const value = typeof authorName === 'string' ? authorName.trim() : '';
  return value || 'Autor desconhecido';
}

function formatRunCount(runCount?: number | null): string {
  const parsed = Number(runCount);
  const count = Number.isFinite(parsed) ? parsed : 0;
  return `${count} ${count === 1 ? 'run' : 'runs'}`;
}

function toRelative(createdAt: string): string {
  try {
    const d = new Date(createdAt);
    if (Number.isNaN(d.getTime())) return 'data indisponível';
    const minutes = Math.floor((Date.now() - d.getTime()) / 60_000);
    if (minutes < 1) return 'agora';
    if (minutes < 60) return `há ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `há ${hours}h`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `há ${days} dia${days === 1 ? '' : 's'}`;
    return d.toLocaleDateString();
  } catch {
    return createdAt;
  }
}

interface DiffDrawerProps {
  fromVersionId: string;
  toVersionId: string;
  onClose: () => void;
}

type DiffChange = { field?: string; from?: unknown; to?: unknown };
type DiffStep = { id?: string; name?: string; changes: DiffChange[] };
type DiffData = {
  metadataChanges: DiffChange[];
  additions: { id?: string; name?: string }[];
  removals: { id?: string; name?: string }[];
  modifications: DiffStep[];
};

const diffBackdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  justifyContent: 'flex-end',
  zIndex: 50,
  overflow: 'hidden',
};

const diffPanelStyle: CSSProperties = {
  width: 'min(100%, 560px)',
  minWidth: 0,
  height: '100%',
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: 'var(--lk-sh-pop)',
  position: 'relative',
  zIndex: 1,
};

const diffBackdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const diffHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
  minWidth: 0,
};

const diffTitleStyle: CSSProperties = {
  minWidth: 0,
  fontWeight: 600,
  fontSize: 13,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const diffBodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: 16,
  fontSize: 12.5,
};

const diffContentStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 18,
};

const diffLineStyle: CSSProperties = {
  padding: '4px 0',
  fontSize: 12,
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
};

const monoDiffLineStyle: CSSProperties = {
  ...diffLineStyle,
  fontSize: 11.5,
};

const nestedDiffLineStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  marginLeft: 12,
  overflowWrap: 'anywhere',
};

/**
 * DiffDrawer — renders `diffVersions` between two versions as an overlay.
 * The diff payload has 4 parts: metadataChanges, additions, removals,
 * modifications. We render each section only when non-empty.
 */
function DiffDrawer({ fromVersionId, toVersionId, onClose }: DiffDrawerProps) {
  // biome-ignore lint/suspicious/noExplicitAny: diffVersions is not present in the generated tRPC router types
  const diffQuery = (trpc.agencyVersionRouter as any).diffVersions.useQuery({ fromVersionId, toVersionId });
  const diff = diffQuery.data as DiffData | undefined;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const previousFocus = typeof document !== 'undefined' ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = getFocusableElements(panelRef.current);
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (previousFocus instanceof HTMLElement && document.contains(previousFocus)) previousFocus.focus();
    };
  }, [onClose]);

  const hasDiff = diff && (diff.metadataChanges.length > 0 || diff.additions.length > 0 || diff.removals.length > 0 || diff.modifications.length > 0);

  return (
    <div style={diffBackdropStyle}>
      <button type="button" aria-label="Fechar diff" onClick={onClose} style={diffBackdropButtonStyle} />
      <div ref={panelRef} style={diffPanelStyle} role="dialog" aria-modal="true" aria-labelledby="agency-version-diff-title" tabIndex={-1}>
        <div style={diffHeaderStyle}>
          <div id="agency-version-diff-title" style={diffTitleStyle}>
            Comparação de versões
          </div>
          <div style={{ flex: 1 }} />
          <Button ref={closeButtonRef} variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label="Fechar diff" />
        </div>
        <div style={diffBodyStyle}>
          {!diff && diffQuery.isLoading && (
            <InlineStatus compact icon="Refresh">
              Carregando diferenças entre a versão selecionada e a versão atual.
            </InlineStatus>
          )}
          {diffQuery.isError && (
            <EmptyState
              icon="X"
              title="Não foi possível carregar o diff"
              description={diffQuery.error?.message ?? 'Atualize a comparação antes de decidir se esta versão deve ser revertida.'}
              tone="error"
              density="inline"
              role="alert"
              actions={[{ label: 'Tentar novamente', onClick: () => void diffQuery.refetch() }]}
            />
          )}
          {diff && (
            <div style={diffContentStyle}>
              {diff.metadataChanges.length > 0 && (
                <DiffSection title="Metadados" color="var(--lk-fg-2)">
                  {diff.metadataChanges.map((m) => (
                    <div key={m.field} className="lk-mono" style={monoDiffLineStyle}>
                      <span style={{ color: 'var(--lk-fg-3)' }}>{formatDiffValue(m.field)}:</span>{' '}
                      <span style={{ color: 'var(--lk-err)' }}>{formatDiffValue(m.from)}</span> →{' '}
                      <span style={{ color: 'var(--lk-ok)' }}>{formatDiffValue(m.to)}</span>
                    </div>
                  ))}
                </DiffSection>
              )}
              {diff.additions.length > 0 && (
                <DiffSection title="Steps adicionados" color="var(--lk-ok)">
                  {diff.additions.map((s) => (
                    <div key={getDiffStepKey('addition', s)} style={diffLineStyle}>
                      <span style={{ color: 'var(--lk-ok)' }}>+ </span>
                      {formatDiffValue(s.name)}
                    </div>
                  ))}
                </DiffSection>
              )}
              {diff.removals.length > 0 && (
                <DiffSection title="Steps removidos" color="var(--lk-err)">
                  {diff.removals.map((s) => (
                    <div key={getDiffStepKey('removal', s)} style={diffLineStyle}>
                      <span style={{ color: 'var(--lk-err)' }}>- </span>
                      {formatDiffValue(s.name)}
                    </div>
                  ))}
                </DiffSection>
              )}
              {diff.modifications.length > 0 && (
                <DiffSection title="Steps modificados" color="var(--lk-info)">
                  {diff.modifications.map((m) => (
                    <div key={getDiffStepKey('modification', m)} style={{ padding: '6px 0', fontSize: 12, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>~ {formatDiffValue(m.name)}</div>
                      {m.changes.map((c) => (
                        <div key={getDiffChangeKey(c)} className="lk-mono" style={nestedDiffLineStyle}>
                          {formatDiffValue(c.field)}: {formatDiffValue(c.from)} → {formatDiffValue(c.to)}
                        </div>
                      ))}
                    </div>
                  ))}
                </DiffSection>
              )}
              {!hasDiff && (
                <EmptyState
                  icon="Git"
                  title="Nenhuma diferença encontrada"
                  description="A versão selecionada e a versão atual têm o mesmo snapshot para metadados e steps."
                  density="inline"
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DiffSection({ title, color, children }: { title: string; color: string; children: ReactNode }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 10.5, color, fontWeight: 600, marginBottom: 6, overflowWrap: 'anywhere' }}>{title}</div>
      {children}
    </div>
  );
}

function formatDiffValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'vazio';
  if (typeof value === 'string') return value;
  return String(value);
}

function getDiffStepKey(kind: string, step: { id?: string; name?: string }): string {
  return `${kind}:${formatDiffValue(step.id ?? step.name)}`;
}

function getDiffChangeKey(change: { field?: string; from?: unknown; to?: unknown }): string {
  return `${formatDiffValue(change.field)}:${formatDiffValue(change.from)}:${formatDiffValue(change.to)}`;
}

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const selector = [
    'a[href]',
    'button:not([disabled])',
    'textarea:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter((element) => !element.hasAttribute('disabled'));
}
