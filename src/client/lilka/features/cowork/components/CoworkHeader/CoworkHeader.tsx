import { type CSSProperties, Fragment } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { type CoworkGroupMode, GroupToggleButton } from './GroupPopover';

export type CoworkViewMode = 'grid' | 'list';

export interface CoworkHeaderProps {
  /** Path segments (e.g. `['~', 'Downloads']`). First segment is the root. */
  pathSegments: string[];
  /** Called when the user clicks a breadcrumb segment; receives segments up to (and including) that index. */
  onNavigate: (segments: string[]) => void;
  viewMode: CoworkViewMode;
  onViewModeChange: (mode: CoworkViewMode) => void;
  searchQuery: string;
  onSearchQueryChange: (next: string) => void;
  /** Whether the right-side chat panel is visible. When false, render the open-chat CTA. */
  chatOpen: boolean;
  onToggleChat: () => void;
  /** History navigation stubs — UI renders but can be wired later by the page. */
  canGoBack?: boolean;
  canGoForward?: boolean;
  onGoBack?: () => void;
  onGoForward?: () => void;
  groupMode: CoworkGroupMode;
  onGroupModeChange: (next: CoworkGroupMode) => void;
}

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  flexShrink: 0,
  minWidth: 0,
  minHeight: 58,
  flexWrap: 'wrap',
};

const identityStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minWidth: 220,
  flex: '1 1 280px',
};

const productIconStyle: CSSProperties = {
  width: 32,
  height: 32,
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-accent)',
  display: 'grid',
  placeItems: 'center',
  flexShrink: 0,
};

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 8,
  flex: '1 1 520px',
  minWidth: 0,
  flexWrap: 'wrap',
};

const toggleGroupStyle: CSSProperties = {
  display: 'flex',
  gap: 2,
  background: 'var(--lk-bg-2)',
  padding: 2,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
};

/**
 * CoworkHeader — Finder-style header with back/forward arrows, a clickable
 * breadcrumb, view-mode toggle (grid/list), search input and an open-chat
 * CTA when the chat panel is collapsed.
 *
 * The breadcrumb is inlined (not the shared `Breadcrumb` molecule) because
 * this variant needs per-segment click handlers — the molecule renders
 * read-only spans.
 * Mirrors mock cowork-mode.jsx:32-47.
 */
export function CoworkHeader({
  pathSegments,
  onNavigate,
  viewMode,
  onViewModeChange,
  searchQuery,
  onSearchQueryChange,
  chatOpen,
  onToggleChat,
  canGoBack = false,
  canGoForward = false,
  onGoBack,
  onGoForward,
  groupMode,
  onGroupModeChange,
}: CoworkHeaderProps) {
  return (
    <div style={headerStyle}>
      <div style={identityStyle}>
        <div style={productIconStyle}>
          <Icon name="Folder" size="md" />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--lk-fg)' }}>Cowork</div>
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.35 }}>
            Organize arquivos, compare duplicados e peça ajuda ao chat no mesmo espaço.
          </div>
        </div>
      </div>

      <div style={toolbarStyle}>
        <Button variant="ghost" size="sm" iconOnly disabled={!canGoBack} onClick={onGoBack} aria-label="Voltar">
          <Icon name="ChevR" size="sm" style={{ transform: 'rotate(180deg)' }} />
        </Button>
        <Button variant="ghost" size="sm" iconOnly disabled={!canGoForward} onClick={onGoForward} aria-label="Avançar">
          <Icon name="ChevR" size="sm" />
        </Button>

        <ClickableBreadcrumb segments={pathSegments} onNavigate={onNavigate} />

        <div style={toggleGroupStyle}>
          <button
            type="button"
            onClick={() => onViewModeChange('grid')}
            className="lk-btn lk-ghost lk-sm lk-icon"
            style={{ background: viewMode === 'grid' ? 'var(--lk-panel)' : 'transparent' }}
            aria-pressed={viewMode === 'grid'}
            aria-label="Grade"
          >
            <Icon name="Grid" size="sm" />
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('list')}
            className="lk-btn lk-ghost lk-sm lk-icon"
            style={{ background: viewMode === 'list' ? 'var(--lk-panel)' : 'transparent' }}
            aria-pressed={viewMode === 'list'}
            aria-label="Lista"
          >
            <Icon name="Menu" size="sm" />
          </button>
        </div>

        <GroupToggleButton value={groupMode} onChange={onGroupModeChange} />

        <div style={{ position: 'relative', minWidth: 150, width: 'clamp(160px, 22vw, 360px)', flex: '1 1 180px', maxWidth: 360 }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder={pathSegments.length > 0 ? `Buscar em ${pathSegments[pathSegments.length - 1]}…` : 'Buscar arquivos…'}
            style={{ ...inputStyle, paddingLeft: 28, width: '100%' }}
            aria-label="Buscar arquivos"
          />
        </div>

        {!chatOpen && (
          <Button variant="accent" size="sm" onClick={onToggleChat} leftIcon={<Icon name="Sparkles" size="sm" />}>
            Abrir chat
          </Button>
        )}
      </div>
    </div>
  );
}

interface ClickableBreadcrumbProps {
  segments: string[];
  onNavigate: (segments: string[]) => void;
}

function ClickableBreadcrumb({ segments, onNavigate }: ClickableBreadcrumbProps) {
  if (segments.length === 0) {
    return <span style={{ fontSize: 13, color: 'var(--lk-fg-3)', flex: '0 1 auto' }}>Nenhuma pasta aberta</span>;
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: '1 1 180px', fontSize: 13, color: 'var(--lk-fg-2)' }}>
      {segments.map((seg, i) => {
        const last = i === segments.length - 1;
        const key = segments.slice(0, i + 1).join('/');
        return (
          <Fragment key={key}>
            {i > 0 && <Icon name="ChevR" size="sm" style={{ color: 'var(--lk-fg-4)' }} />}
            <button
              type="button"
              onClick={() => onNavigate(segments.slice(0, i + 1))}
              disabled={last}
              style={{
                border: 0,
                padding: '2px 4px',
                borderRadius: 4,
                background: 'transparent',
                cursor: last ? 'default' : 'pointer',
                color: last ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
                fontWeight: last ? 600 : 400,
                fontSize: 13,
                fontFamily: 'inherit',
                maxWidth: 220,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {seg}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}
