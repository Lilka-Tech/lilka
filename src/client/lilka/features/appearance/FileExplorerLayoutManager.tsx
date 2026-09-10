import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { resolveCodeExplorerTreeMetrics } from '@/client/lilka/features/code/utils/codeExplorerTreeMetrics';
import { t as uiText } from '@/client/lilka/i18n';
import type { CodeExplorerTreeDensity } from '@/server/shared/schemas/appearance-schemas';

type CodeExplorerViewMode = 'tree' | 'grid';

const VIEW_OPTIONS: { id: CodeExplorerViewMode; label: string; description: string }[] = [
  {
    id: 'tree',
    label: uiText('appearance.tree.7b03d3'),
    description: uiText('appearance.an.ide.style.hierarchical.list.with.expandable.folders.98e099'),
  },
  {
    id: 'grid',
    label: 'Explorer',
    description: uiText('appearance.a.finder.style.icon.grid.using.the.active.icon.53492b'),
  },
];

const DENSITY_OPTIONS: { id: CodeExplorerTreeDensity; label: string; description: string }[] = [
  { id: 'compact', label: uiText('components.compact.a299f9'), description: uiText('appearance.more.items.visible.in.the.tree.c4c7e1') },
  { id: 'default', label: uiText('appearance.default.d8e007'), description: uiText('appearance.a.balance.of.readability.and.density.cc6a43') },
  { id: 'comfortable', label: uiText('appearance.comfortable.6dd2cd'), description: uiText('appearance.larger.text.and.icons.for.extended.reading.20a382') },
];

const optionGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
  gap: 10,
};

const optionButtonStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  alignItems: 'stretch',
  padding: 12,
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  cursor: 'pointer',
  textAlign: 'left',
  minWidth: 0,
};

const previewShellStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  minHeight: 88,
  padding: 10,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

function TreePreview({ density }: { density: CodeExplorerTreeDensity }) {
  const metrics = resolveCodeExplorerTreeMetrics(density);
  return (
    <div style={{ width: '100%', display: 'grid', gap: 4, fontSize: metrics.fontSize }}>
      {[
        { indent: 0, folder: true },
        { indent: 12, folder: false },
        { indent: 12, folder: false },
        { indent: 0, folder: true },
      ].map((row, index) => (
        <div key={index} style={{ display: 'flex', alignItems: 'center', gap: 4, paddingLeft: row.indent, minHeight: metrics.rowMinHeight }}>
          {row.folder ? (
            <Icon name="ChevR" size="sm" style={{ width: metrics.chevronSize, height: metrics.chevronSize, color: 'var(--lk-fg-4)' }} />
          ) : (
            <span style={{ width: metrics.chevronSize }} />
          )}
          <Icon
            name={row.folder ? 'Folder' : 'File'}
            size="sm"
            style={{ width: metrics.iconSize, height: metrics.iconSize, color: row.folder ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }}
          />
          <span style={{ height: 4, borderRadius: 999, background: 'var(--lk-fg-4)', opacity: 0.45, flex: 1, maxWidth: row.folder ? 52 : 68 }} />
        </div>
      ))}
    </div>
  );
}

function GridPreview() {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, width: '100%' }}>
      {['Folder', 'Folder', 'File', 'File', 'File', 'Folder'].map((icon, index) => (
        <div key={index} style={{ display: 'grid', justifyItems: 'center', gap: 4 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: 6,
              border: '1px solid var(--lk-border)',
              background: 'var(--lk-bg-3)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <Icon
              name={icon as 'Folder' | 'File'}
              size="sm"
              style={{ width: 12, height: 12, color: icon === 'Folder' ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }}
            />
          </div>
          <span style={{ width: 24, height: 3, borderRadius: 999, background: 'var(--lk-fg-4)', opacity: 0.35 }} />
        </div>
      ))}
    </div>
  );
}

export function FileExplorerLayoutManager() {
  const { preferences, updatePreferences } = useWorkspacePreferences();
  const activeMode = preferences.codeExplorerViewMode ?? 'tree';
  const activeDensity = preferences.codeExplorerTreeDensity ?? 'default';

  return (
    <CollapsibleCard
      defaultExpanded
      title={uiText('appearance.file.explorer.566e36')}
      subtitle={uiText('appearance.choose.how.project.files.appear.in.work.and.code.831f2b')}
    >
      <div style={{ display: 'grid', gap: 16 }}>
        <div style={optionGridStyle}>
          {VIEW_OPTIONS.map((option) => {
            const selected = activeMode === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                onClick={() => updatePreferences({ codeExplorerViewMode: option.id })}
                style={{
                  ...optionButtonStyle,
                  borderColor: selected ? 'var(--lk-accent)' : 'var(--lk-border)',
                  boxShadow: selected ? '0 0 0 1px color-mix(in oklab, var(--lk-accent) 35%, transparent)' : undefined,
                  background: selected ? 'color-mix(in oklab, var(--lk-accent-soft) 55%, var(--lk-bg))' : 'var(--lk-bg)',
                }}
              >
                <div style={previewShellStyle}>{option.id === 'tree' ? <TreePreview density={activeDensity} /> : <GridPreview />}</div>
                <div style={{ display: 'grid', gap: 4 }}>
                  <strong style={{ fontSize: 12, color: 'var(--lk-fg)' }}>{option.label}</strong>
                  <span style={{ fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>{option.description}</span>
                </div>
              </button>
            );
          })}
        </div>

        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'grid', gap: 2 }}>
            <strong style={{ fontSize: 12, color: 'var(--lk-fg)' }}>{uiText('appearance.tree.size.2c3db5')}</strong>
            <span style={{ fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>
              {uiText('appearance.adjusts.font.icons.and.row.height.in.the.tree.111738')}
            </span>
          </div>
          <div style={{ ...optionGridStyle, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))' }}>
            {DENSITY_OPTIONS.map((option) => {
              const selected = activeDensity === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => updatePreferences({ codeExplorerTreeDensity: option.id })}
                  style={{
                    ...optionButtonStyle,
                    gap: 8,
                    borderColor: selected ? 'var(--lk-accent)' : 'var(--lk-border)',
                    boxShadow: selected ? '0 0 0 1px color-mix(in oklab, var(--lk-accent) 35%, transparent)' : undefined,
                    background: selected ? 'color-mix(in oklab, var(--lk-accent-soft) 55%, var(--lk-bg))' : 'var(--lk-bg)',
                  }}
                >
                  <div style={{ ...previewShellStyle, minHeight: 72, padding: 8 }}>
                    <TreePreview density={option.id} />
                  </div>
                  <div style={{ display: 'grid', gap: 2 }}>
                    <strong style={{ fontSize: 12, color: 'var(--lk-fg)' }}>{option.label}</strong>
                    <span style={{ fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>{option.description}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </CollapsibleCard>
  );
}
