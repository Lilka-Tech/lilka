import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgencyVersionResponse } from '@/server/lilka/agency-versions/inbound/dtos/agency-version.dto';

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
 *   - Diff → compares the stored configuration with the current version.
 *   - Reverter → restores the selected version using setCurrentVersion.
 *
 * Diff payload shape is from `AgencyVersionDto.DiffResponse`: additions +
 * removals + modifications + metadataChanges.
 */
export function VersionsTab({ agencyId }: VersionsTabProps) {
  const utils = trpc.useUtils();
  const versionsQuery = trpc.agencyVersionRouter.queryVersionsByAgency.useQuery({ agencyId });
  const [diffTarget, setDiffTarget] = useState<string | null>(null);

  const revertMutation = trpc.agencyVersionRouter.setCurrentVersion.useMutation({
    onSuccess: () => {
      utils.agencyVersionRouter.queryVersionsByAgency.invalidate({ agencyId });
      utils.agencyRouter.queryAgencyById.invalidate({ id: agencyId });
      void utils.agencyRouter.queryAgencies.invalidate();
      void utils.agencyRouter.queryAgenciesByProject.invalidate();
      utils.stepRouter.queryStepsByAgency.invalidate(agencyId);
    },
  });

  const saveMutation = trpc.agencyVersionRouter.saveAsNewVersion.useMutation({
    onSuccess: () => {
      void utils.agencyVersionRouter.queryVersionsByAgency.invalidate({ agencyId });
    },
  });
  const versions = (versionsQuery.data ?? []) as AgencyVersionResponse[];
  const current = versions.find((v) => v.isCurrent) ?? versions[0];
  const isInitialLoading = versionsQuery.isLoading && versions.length === 0;
  const isInitialError = versionsQuery.isError && versions.length === 0;

  const handleRevert = (versionId: string, versionLabel: string) => {
    if (typeof window === 'undefined') return;
    const safeLabel = formatVersionLabel(versionLabel);
    if (window.confirm(uiText('console.revert.to.saved.settings.will.be.restored.the.bd0476', { value0: safeLabel }))) {
      revertMutation.mutate({ id: versionId, agencyId });
    }
  };

  return (
    <div style={rootStyle}>
      <div style={timelineContainerStyle}>
        <Button variant="default" size="sm" disabled={saveMutation.isPending || revertMutation.isPending} onClick={() => saveMutation.mutate({ agencyId })}>
          {uiText('console.save.new.version.d16d9e')}
        </Button>
        {saveMutation.isError && <InlineStatus tone="error">{saveMutation.error.message}</InlineStatus>}
        <div style={statusStackStyle}>
          {revertMutation.isPending ? (
            <InlineStatus compact icon="Refresh">
              {uiText('console.restoring.the.selected.version.s.configuration.bc9c24')}
            </InlineStatus>
          ) : null}
          {revertMutation.isError ? (
            <InlineStatus tone="error" compact>
              {revertMutation.error?.message ?? uiText('console.could.not.revert.to.this.version.refresh.the.timeline.871a4e')}
            </InlineStatus>
          ) : null}
          {versionsQuery.isError && versions.length > 0 ? (
            <InlineStatus tone="error" compact>
              {uiText('console.the.timeline.could.not.be.refreshed.the.items.below.60401e')}
            </InlineStatus>
          ) : null}
        </div>

        {isInitialLoading ? (
          <div style={stateShellStyle}>
            <EmptyState
              icon="Refresh"
              title={uiText('console.loading.versions.e79308')}
              description={uiText('console.the.list.shows.agency.configuration.versions.for.comparison.and.37ff35')}
              density="fill"
              role="status"
            />
          </div>
        ) : isInitialError ? (
          <div style={stateShellStyle}>
            <EmptyState
              icon="X"
              title={uiText('console.could.not.load.versions.daf23d')}
              description={versionsQuery.error?.message ?? uiText('console.refresh.the.timeline.before.comparing.or.reverting.this.agency.47270d')}
              tone="error"
              density="fill"
              role="alert"
              actions={[{ label: uiText('components.try.again.04fc24'), onClick: () => void versionsQuery.refetch() }]}
            />
          </div>
        ) : versions.length === 0 ? (
          <div style={stateShellStyle}>
            <EmptyState
              icon="Git"
              title={uiText('console.no.saved.versions.52fffb')}
              description={uiText('console.use.save.new.version.to.save.the.agency.s.fc240c')}
              density="fill"
            />
          </div>
        ) : (
          versions.map((v, i) => {
            const isCurrent = v.isCurrent;
            const versionLabel = formatVersionLabel(`v${v.version}`);
            const message = formatVersionMessage(v.snapshotJson.description);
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
                    {isCurrent && <Chip tone="accent">{uiText('components.current.1e12c8')}</Chip>}
                    <div style={actionRowStyle}>
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<Icon name="Eye" size="sm" />}
                        onClick={() => setDiffTarget(v.id)}
                        disabled={!current || current.id === v.id}
                      >
                        {uiText('components.view.diff.cea235')}
                      </Button>
                      {!isCurrent && (
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<Icon name="Refresh" size="sm" />}
                          onClick={() => handleRevert(v.id, versionLabel)}
                          disabled={revertMutation.isPending}
                        >
                          {uiText('components.revert.13931a')}
                        </Button>
                      )}
                    </div>
                  </div>
                  <div style={messageStyle}>{message}</div>
                  <small>{v.snapshotJson.name} · {v.id.slice(0, 8)}</small>
                </div>
              </div>
            );
          })
        )}
      </div>
      {diffTarget && current && (
        <DiffDrawer fromVersion={versions.find((version) => version.id === diffTarget)!} toVersion={current} onClose={() => setDiffTarget(null)} />
      )}
    </div>
  );
}

function formatVersionLabel(label?: string | null): string {
  const value = typeof label === 'string' ? label.trim() : '';
  return value || uiText('console.unlabeled.version.cd4bff');
}

function formatVersionMessage(message?: string | null): string {
  const value = typeof message === 'string' ? message.trim() : '';
  return value || uiText('console.snapshot.published.without.a.message.56a0ae');
}

interface DiffDrawerProps {
  fromVersion: AgencyVersionResponse;
  toVersion: AgencyVersionResponse;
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
  zIndex: 1200,
  overflow: 'hidden',
};

const diffPanelStyle: CSSProperties = {
  width: 'min(100%, 560px)',
  minWidth: 0,
  height: '100%',
  background: 'var(--lk-panel-solid)',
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
function DiffDrawer({ fromVersion, toVersion, onClose }: DiffDrawerProps) {
  const diff = compareAgencyVersionSnapshots(fromVersion.snapshotJson, toVersion.snapshotJson);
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
      <button type="button" aria-label={uiText('console.close.diff.4497f2')} onClick={onClose} style={diffBackdropButtonStyle} />
      <div ref={panelRef} style={diffPanelStyle} role="dialog" aria-modal="true" aria-labelledby="agency-version-diff-title" tabIndex={-1}>
        <div style={diffHeaderStyle}>
          <div id="agency-version-diff-title" style={diffTitleStyle}>
            {uiText('console.version.comparison.2adb02')}
          </div>
          <div style={{ flex: 1 }} />
          <Button
            ref={closeButtonRef}
            variant="ghost"
            size="sm"
            iconOnly
            leftIcon={<Icon name="X" size="sm" />}
            onClick={onClose}
            aria-label={uiText('console.close.diff.4497f2')}
          />
        </div>
        <div style={diffBodyStyle}>
          {diff && (
            <div style={diffContentStyle}>
              {diff.metadataChanges.length > 0 && (
                <DiffSection title={uiText('components.metadata.3d374f')} color="var(--lk-fg-2)">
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
                <DiffSection title={uiText('components.steps.added.6b0f49')} color="var(--lk-ok)">
                  {diff.additions.map((s) => (
                    <div key={getDiffStepKey('addition', s)} style={diffLineStyle}>
                      <span style={{ color: 'var(--lk-ok)' }}>+ </span>
                      {formatDiffValue(s.name)}
                    </div>
                  ))}
                </DiffSection>
              )}
              {diff.removals.length > 0 && (
                <DiffSection title={uiText('components.steps.removed.53cac2')} color="var(--lk-err)">
                  {diff.removals.map((s) => (
                    <div key={getDiffStepKey('removal', s)} style={diffLineStyle}>
                      <span style={{ color: 'var(--lk-err)' }}>- </span>
                      {formatDiffValue(s.name)}
                    </div>
                  ))}
                </DiffSection>
              )}
              {diff.modifications.length > 0 && (
                <DiffSection title={uiText('components.steps.modified.1105d9')} color="var(--lk-info)">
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
                  title={uiText('console.no.differences.found.a49c81')}
                  description={uiText('console.the.selected.and.current.versions.have.identical.metadata.and.8000a1')}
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
  if (value === null || value === undefined || value === '') return uiText('components.empty.8af2cc');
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

export function compareAgencyVersionSnapshots(from: Record<string, unknown>, to: Record<string, unknown>): DiffData {
  const fields = [...new Set([...Object.keys(from), ...Object.keys(to)])].filter((field) => field !== 'projectId').sort();
  return {
    metadataChanges: fields
      .filter((field) => JSON.stringify(from[field]) !== JSON.stringify(to[field]))
      .map((field) => ({ field, from: from[field], to: to[field] })),
    additions: [],
    removals: [],
    modifications: [],
  };
}
