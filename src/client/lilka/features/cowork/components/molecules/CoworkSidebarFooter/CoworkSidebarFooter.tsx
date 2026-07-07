import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle as sharedInputStyle } from '@/client/lilka/components/molecules/inputStyle';
import type { CoworkViewMode } from '../../CoworkHeader';
import { type CoworkGroupMode, GroupToggleButton } from '../../CoworkHeader';

export interface CoworkSidebarFooterProps {
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  searchPlaceholder?: string;
  viewMode: CoworkViewMode;
  onViewModeChange: (mode: CoworkViewMode) => void;
  groupMode: CoworkGroupMode;
  onGroupModeChange: (mode: CoworkGroupMode) => void;
  hiddenPathCount: number;
  showHiddenPaths: boolean;
  onShowHiddenPathsChange: (show: boolean) => void;
}

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '6px 6px 8px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
};

const iconButtonStyle: CSSProperties = {
  width: 28,
  height: 28,
  minWidth: 28,
  borderRadius: 6,
  border: 0,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  display: 'grid',
  placeItems: 'center',
  cursor: 'pointer',
  flexShrink: 0,
};

const viewToggleGroupStyle: CSSProperties = {
  display: 'flex',
  gap: 1,
  background: 'var(--lk-bg)',
  padding: 1,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  flexShrink: 0,
};

const searchWrapStyle: CSSProperties = {
  position: 'relative',
  flex: 1,
  minWidth: 0,
};

const searchInputStyle: CSSProperties = {
  ...sharedInputStyle,
  height: 28,
  minHeight: 28,
  padding: '0 8px 0 24px',
  fontSize: 11.5,
  borderRadius: 6,
  width: '100%',
};

export function CoworkSidebarFooter({
  searchQuery,
  onSearchQueryChange,
  searchPlaceholder = 'Buscar arquivos',
  viewMode,
  onViewModeChange,
  groupMode,
  onGroupModeChange,
  hiddenPathCount,
  showHiddenPaths,
  onShowHiddenPathsChange,
}: CoworkSidebarFooterProps) {
  return (
    <div role="toolbar" style={footerStyle} aria-label="Ferramentas do Cowork">
      {hiddenPathCount > 0 && (
        <button
          type="button"
          aria-pressed={showHiddenPaths}
          aria-label={showHiddenPaths ? 'Ocultar itens ocultos' : 'Mostrar itens ocultos'}
          title={showHiddenPaths ? 'Ocultar itens ocultos' : 'Mostrar itens ocultos'}
          onClick={() => onShowHiddenPathsChange(!showHiddenPaths)}
          style={{
            ...iconButtonStyle,
            color: showHiddenPaths ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
          }}
        >
          <Icon name={showHiddenPaths ? 'Eye' : 'EyeOff'} size="sm" />
        </button>
      )}
      <div style={searchWrapStyle}>
        <Icon
          name="Search"
          size="sm"
          style={{ position: 'absolute', left: 7, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-4)', pointerEvents: 'none' }}
        />
        <input
          value={searchQuery}
          onChange={(event) => onSearchQueryChange(event.target.value)}
          placeholder={searchPlaceholder}
          aria-label="Buscar arquivos na pasta atual"
          style={searchInputStyle}
          spellCheck={false}
        />
      </div>
      <div style={viewToggleGroupStyle}>
        <button
          type="button"
          onClick={() => onViewModeChange('grid')}
          aria-pressed={viewMode === 'grid'}
          aria-label="Visualização em grade"
          title="Grade"
          style={{
            ...iconButtonStyle,
            width: 24,
            height: 24,
            minWidth: 24,
            background: viewMode === 'grid' ? 'var(--lk-panel)' : 'transparent',
          }}
        >
          <Icon name="Grid" size="sm" />
        </button>
        <button
          type="button"
          onClick={() => onViewModeChange('list')}
          aria-pressed={viewMode === 'list'}
          aria-label="Visualização em lista"
          title="Lista"
          style={{
            ...iconButtonStyle,
            width: 24,
            height: 24,
            minWidth: 24,
            background: viewMode === 'list' ? 'var(--lk-panel)' : 'transparent',
          }}
        >
          <Icon name="List" size="sm" />
        </button>
      </div>
      <GroupToggleButton value={groupMode} onChange={onGroupModeChange} compact />
    </div>
  );
}
