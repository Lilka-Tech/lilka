// @ts-nocheck
import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';

export interface VersionsTabProps {
  agencyId: string;
}

const rootStyle: CSSProperties = {
  flex: 1,
  padding: 32,
  overflowY: 'auto',
  background: 'var(--lk-bg-2)',
  position: 'relative',
};

const timelineContainerStyle: CSSProperties = {
  maxWidth: 760,
  margin: '0 auto',
  display: 'flex',
  flexDirection: 'column',
  gap: 0,
};

const itemRowStyle: CSSProperties = {
  display: 'flex',
  gap: 14,
  padding: '14px 0',
  borderBottom: '1px solid var(--lk-divider)',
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

  const revertMutation = trpc.agencyVersionRouter.revertToVersion.useMutation({
    onSuccess: () => {
      utils.agencyVersionRouter.queryVersionsByAgency.invalidate({ agencyId });
      utils.agencyRouter.queryAgencyById.invalidate({ id: agencyId });
      utils.stepRouter.queryStepsByAgency.invalidate(agencyId);
    },
  });

  const versions = versionsQuery.data ?? [];
  const current = versions.find((v) => v.isCurrent) ?? versions[0];

  const handleRevert = (versionId: string, versionLabel: string) => {
    if (typeof window === 'undefined') return;
    if (window.confirm(`Reverter para ${versionLabel}? Uma nova versão será criada com o snapshot selecionado.`)) {
      revertMutation.mutate({ versionId });
    }
  };

  return (
    <div style={rootStyle}>
      <div style={timelineContainerStyle}>
        {versions.length === 0 && (
          <div style={{ color: 'var(--lk-fg-3)', fontSize: 12.5, padding: 32, textAlign: 'center' }}>
            Nenhuma versão publicada ainda. Clique em "Publicar vN" no topo pra criar a primeira.
          </div>
        )}
        {versions.map((v, i) => {
          const isCurrent = v.isCurrent;
          return (
            <div key={v.id} style={itemRowStyle}>
              <div style={{ width: 20, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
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
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="lk-mono" style={{ fontWeight: 600, fontSize: 13 }}>
                    {v.versionLabel}
                  </span>
                  {isCurrent && <Chip tone="accent">atual</Chip>}
                  <div style={{ flex: 1 }} />
                  <span className="lk-mono" style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
                    {v.runCount} runs
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<Icon name="Eye" size="sm" />}
                    onClick={() => setDiffTarget(v.id)}
                    disabled={!current || current.id === v.id}
                  >
                    Diff
                  </Button>
                  {!isCurrent && (
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<Icon name="Refresh" size="sm" />}
                      onClick={() => handleRevert(v.id, v.versionLabel)}
                      disabled={revertMutation.isPending}
                    >
                      Reverter
                    </Button>
                  )}
                </div>
                <div style={{ fontSize: 12.5, marginTop: 4 }}>{v.message}</div>
                <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 }}>
                  {v.authorName} · {toRelative(v.createdAt)}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {diffTarget && current && <DiffDrawer fromVersionId={diffTarget} toVersionId={current.id} onClose={() => setDiffTarget(null)} />}
    </div>
  );
}

function toRelative(createdAt: string): string {
  try {
    const d = new Date(createdAt);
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

const diffBackdropStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  justifyContent: 'flex-end',
  zIndex: 50,
};

const diffPanelStyle: CSSProperties = {
  width: 520,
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

/**
 * DiffDrawer — renders `diffVersions` between two versions as an overlay.
 * The diff payload has 4 parts: metadataChanges, additions, removals,
 * modifications. We render each section only when non-empty.
 */
function DiffDrawer({ fromVersionId, toVersionId, onClose }: DiffDrawerProps) {
  const diffQuery = trpc.agencyVersionRouter.diffVersions.useQuery({ fromVersionId, toVersionId });
  const diff = diffQuery.data;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div style={diffBackdropStyle}>
      <button type="button" aria-label="Fechar diff" onClick={onClose} style={diffBackdropButtonStyle} />
      <div style={diffPanelStyle} role="dialog" aria-modal="true" aria-label="Comparação de versões">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>Diff de versões</div>
          <div style={{ flex: 1 }} />
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label="Fechar" />
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 16, fontSize: 12.5 }}>
          {!diff && diffQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)' }}>Carregando diff…</div>}
          {diffQuery.isError && <div style={{ color: 'var(--lk-err)' }}>Erro ao carregar diff.</div>}
          {diff && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {diff.metadataChanges.length > 0 && (
                <DiffSection title="Metadados" color="var(--lk-fg-2)">
                  {diff.metadataChanges.map((m) => (
                    <div key={m.field} className="lk-mono" style={{ fontSize: 11.5, padding: '4px 0' }}>
                      <span style={{ color: 'var(--lk-fg-3)' }}>{m.field}:</span> <span style={{ color: 'var(--lk-err)' }}>{m.from}</span> →{' '}
                      <span style={{ color: 'var(--lk-ok)' }}>{m.to}</span>
                    </div>
                  ))}
                </DiffSection>
              )}
              {diff.additions.length > 0 && (
                <DiffSection title="Steps adicionados" color="var(--lk-ok)">
                  {diff.additions.map((s) => (
                    <div key={s.name} style={{ padding: '4px 0', fontSize: 12 }}>
                      <span style={{ color: 'var(--lk-ok)' }}>+ </span>
                      {s.name}
                    </div>
                  ))}
                </DiffSection>
              )}
              {diff.removals.length > 0 && (
                <DiffSection title="Steps removidos" color="var(--lk-err)">
                  {diff.removals.map((s) => (
                    <div key={s.name} style={{ padding: '4px 0', fontSize: 12 }}>
                      <span style={{ color: 'var(--lk-err)' }}>- </span>
                      {s.name}
                    </div>
                  ))}
                </DiffSection>
              )}
              {diff.modifications.length > 0 && (
                <DiffSection title="Steps modificados" color="var(--lk-info)">
                  {diff.modifications.map((m) => (
                    <div key={m.name} style={{ padding: '6px 0', fontSize: 12 }}>
                      <div style={{ fontWeight: 600 }}>~ {m.name}</div>
                      {m.changes.map((c) => (
                        <div key={c.field} className="lk-mono" style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginLeft: 12 }}>
                          {c.field}: {c.from} → {c.to}
                        </div>
                      ))}
                    </div>
                  ))}
                </DiffSection>
              )}
              {diff.additions.length === 0 && diff.removals.length === 0 && diff.modifications.length === 0 && diff.metadataChanges.length === 0 && (
                <div style={{ color: 'var(--lk-fg-3)' }}>Nenhuma diferença entre as versões selecionadas.</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DiffSection({ title, color, children }: { title: string; color: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, color, fontWeight: 600, marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  );
}
