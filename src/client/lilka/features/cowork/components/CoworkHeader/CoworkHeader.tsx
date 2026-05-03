import { type CSSProperties, Fragment } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';

export type CoworkViewMode = 'grid' | 'list';

export interface CoworkHeaderProps {
  /** Path segments (e.g. `['~', 'Downloads']`). First segment is the root. */
  pathSegments: string[];
  /** Called when the user clicks a breadcrumb segment; receives segments up to (and including) that index. */
  onNavigate: (segments: string[]) => void;
  searchQuery: string;
  onSearchQueryChange: (next: string) => void;
  /** History navigation stubs — UI renders but can be wired later by the page. */
  canGoBack?: boolean;
  canGoForward?: boolean;
  onGoBack?: () => void;
  onGoForward?: () => void;
  canReload?: boolean;
  isReloading?: boolean;
  onReload?: () => void;
}

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '8px 12px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  flexShrink: 0,
  minWidth: 0,
  minHeight: 52,
  boxSizing: 'border-box',
};

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  flex: 1,
  minWidth: 0,
};

/**
 * CoworkHeader — Finder-style header with back/forward arrows, a clickable
 * breadcrumb and search input.
 *
 * The breadcrumb is inlined (not the shared `Breadcrumb` molecule) because
 * this variant needs per-segment click handlers — the molecule renders
 * read-only spans.
 * Mirrors mock cowork-mode.jsx:32-47.
 */
export function CoworkHeader({
  pathSegments,
  onNavigate,
  searchQuery,
  onSearchQueryChange,
  canGoBack = false,
  canGoForward = false,
  onGoBack,
  onGoForward,
  canReload = false,
  isReloading = false,
  onReload,
}: CoworkHeaderProps) {
  return (
    <div style={headerStyle}>
      <div style={toolbarStyle}>
        <Button variant="ghost" size="sm" iconOnly disabled={!canGoBack} onClick={onGoBack} aria-label="Voltar">
          <Icon name="ChevR" size="sm" style={{ transform: 'rotate(180deg)' }} />
        </Button>
        <Button variant="ghost" size="sm" iconOnly disabled={!canGoForward} onClick={onGoForward} aria-label="Avançar">
          <Icon name="ChevR" size="sm" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          disabled={!canReload || isReloading}
          onClick={onReload}
          aria-label="Recarregar pasta"
          title="Recarregar pasta"
        >
          <Icon name="Refresh" size="sm" />
        </Button>

        <ClickableBreadcrumb segments={pathSegments} onNavigate={onNavigate} />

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
