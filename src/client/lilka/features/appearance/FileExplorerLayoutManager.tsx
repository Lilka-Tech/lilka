import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { resolveCodeExplorerTreeMetrics } from '@/client/lilka/features/code/utils/codeExplorerTreeMetrics';
import { t as uiText } from '@/client/lilka/i18n';
import type { CodeExplorerTreeDensity } from '@/server/shared/schemas/appearance-schemas';
import styles from './FileExplorerLayoutManager.module.css';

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

function TreePreview({ density }: { density: CodeExplorerTreeDensity }) {
  const metrics = resolveCodeExplorerTreeMetrics(density);
  return (
    <div className={styles.treePreview} style={{ fontSize: metrics.fontSize }}>
      {[
        { indent: 0, folder: true },
        { indent: 12, folder: false },
        { indent: 12, folder: false },
        { indent: 0, folder: true },
      ].map((row, index) => (
        <div key={index} className={styles.treeRow} style={{ paddingLeft: row.indent, minHeight: metrics.rowMinHeight }}>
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
          <span className={styles.treeSkeleton} style={{ maxWidth: row.folder ? 52 : 68 }} />
        </div>
      ))}
    </div>
  );
}

function GridPreview() {
  return (
    <div className={styles.gridPreview}>
      {['Folder', 'Folder', 'File', 'File', 'File', 'Folder'].map((icon, index) => (
        <div key={index} className={styles.gridCell}>
          <div className={styles.gridIconBox}>
            <Icon
              name={icon as 'Folder' | 'File'}
              size="sm"
              className={styles.icon12}
              style={{ color: icon === 'Folder' ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }}
            />
          </div>
          <span className={styles.gridSkeleton} />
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
      <div className={styles.sections}>
        <div className={styles.optionGrid}>
          {VIEW_OPTIONS.map((option) => {
            const selected = activeMode === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                onClick={() => updatePreferences({ codeExplorerViewMode: option.id })}
                className={styles.optionButton}
                data-selected={selected}
              >
                <div className={styles.previewShell}>{option.id === 'tree' ? <TreePreview density={activeDensity} /> : <GridPreview />}</div>
                <div className={styles.optionText}>
                  <strong className={styles.optionLabel}>{option.label}</strong>
                  <span className={styles.optionDescription}>{option.description}</span>
                </div>
              </button>
            );
          })}
        </div>

        <div className={styles.densitySection}>
          <div className={styles.densityHeader}>
            <strong className={styles.optionLabel}>{uiText('appearance.tree.size.2c3db5')}</strong>
            <span className={styles.optionDescription}>{uiText('appearance.adjusts.font.icons.and.row.height.in.the.tree.111738')}</span>
          </div>
          <div className={`${styles.optionGrid} ${styles.densityGrid}`}>
            {DENSITY_OPTIONS.map((option) => {
              const selected = activeDensity === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => updatePreferences({ codeExplorerTreeDensity: option.id })}
                  className={`${styles.optionButton} ${styles.densityOptionButton}`}
                  data-selected={selected}
                >
                  <div className={`${styles.previewShell} ${styles.densityPreviewShell}`}>
                    <TreePreview density={option.id} />
                  </div>
                  <div className={`${styles.optionText} ${styles.densityOptionText}`}>
                    <strong className={styles.optionLabel}>{option.label}</strong>
                    <span className={styles.optionDescription}>{option.description}</span>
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
