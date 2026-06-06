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
  padding: '6px 12px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  flexShrink: 0,
  minWidth: 0,
  minHeight: 56,
  boxSizing: 'border-box',
  overflow: 'visible',
};

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  flex: 1,
  minWidth: 0,
  flexWrap: 'nowrap',
};

const navButtonsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  flex: '0 0 auto',
};

const searchShellStyle: CSSProperties = {
  position: 'relative',
  minWidth: 112,
  width: 'clamp(112px, 22vw, 320px)',
  flex: '1 1 180px',
  maxWidth: 320,
};

const searchIconStyle: CSSProperties = {
  position: 'absolute',
  left: 10,
  top: '50%',
  transform: 'translateY(-50%)',
  color: 'var(--lk-fg-3)',
  pointerEvents: 'none',
};

const iconButtonHitAreaClassName = 'min-h-11 min-w-11 shrink-0';

const breadcrumbNavStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  minWidth: 0,
  flex: '999 1 auto',
  fontSize: 13,
  color: 'var(--lk-fg-2)',
  overflowX: 'auto',
  overflowY: 'hidden',
  scrollbarWidth: 'none',
};

const breadcrumbSeparatorStyle: CSSProperties = {
  color: 'var(--lk-fg-4)',
  flexShrink: 0,
};

const emptyBreadcrumbStyle: CSSProperties = {
  fontSize: 13,
  color: 'var(--lk-fg-3)',
  flex: '999 1 auto',
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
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
  const currentFolderName = pathSegments[pathSegments.length - 1];
  const searchPlaceholder = getSearchPlaceholder(currentFolderName);

  return (
    <div style={headerStyle}>
      <div style={toolbarStyle}>
        <div style={navButtonsStyle}>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            disabled={!canGoBack}
            onClick={onGoBack}
            aria-label="Voltar"
            title="Voltar"
            className={iconButtonHitAreaClassName}
          >
            <Icon name="ChevR" size="sm" style={{ transform: 'rotate(180deg)' }} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            disabled={!canGoForward}
            onClick={onGoForward}
            aria-label="Avançar"
            title="Avançar"
            className={iconButtonHitAreaClassName}
          >
            <Icon name="ChevR" size="sm" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            disabled={!canReload || isReloading}
            onClick={onReload}
            aria-label={isReloading ? 'Recarregando pasta' : 'Recarregar pasta'}
            title={isReloading ? 'Recarregando pasta' : 'Recarregar pasta'}
            className={iconButtonHitAreaClassName}
          >
            <Icon name="Refresh" size="sm" />
          </Button>
        </div>

        <ClickableBreadcrumb segments={pathSegments} onNavigate={onNavigate} />

        <div style={searchShellStyle}>
          <Icon name="Search" size="sm" style={searchIconStyle} />
          <input
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder={searchPlaceholder}
            title={currentFolderName ? `Buscar em ${currentFolderName}` : 'Buscar arquivos'}
            style={{ ...inputStyle, paddingLeft: 28, width: '100%', minWidth: 0, height: 44 }}
            aria-label={currentFolderName ? `Buscar arquivos em ${currentFolderName}` : 'Buscar arquivos'}
          />
        </div>
      </div>
    </div>
  );
}

function getSearchPlaceholder(currentFolderName?: string): string {
  const folderName = currentFolderName?.trim();
  if (!folderName) return 'Buscar arquivos...';
  return `Buscar em ${truncateMiddle(folderName, 28)}...`;
}

function truncateMiddle(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  const edgeLength = Math.max(4, Math.floor((maxLength - 3) / 2));
  return `${value.slice(0, edgeLength)}...${value.slice(-edgeLength)}`;
}

interface ClickableBreadcrumbProps {
  segments: string[];
  onNavigate: (segments: string[]) => void;
}

function ClickableBreadcrumb({ segments, onNavigate }: ClickableBreadcrumbProps) {
  if (segments.length === 0) {
    return <span style={emptyBreadcrumbStyle}>Nenhuma pasta aberta</span>;
  }
  return (
    <nav style={breadcrumbNavStyle} aria-label="Caminho atual">
      {segments.map((seg, i) => {
        const last = i === segments.length - 1;
        const key = segments.slice(0, i + 1).join('/');
        const segmentLabel = last ? `${seg} (pasta atual)` : `Ir para ${seg}`;
        return (
          <Fragment key={key}>
            {i > 0 && <Icon name="ChevR" size="sm" style={breadcrumbSeparatorStyle} />}
            <button
              type="button"
              onClick={last ? undefined : () => onNavigate(segments.slice(0, i + 1))}
              aria-disabled={last ? true : undefined}
              aria-current={last ? 'page' : undefined}
              aria-label={segmentLabel}
              tabIndex={last ? -1 : undefined}
              title={segmentLabel}
              style={{
                border: 0,
                minHeight: 44,
                minWidth: 44,
                padding: '0 10px',
                borderRadius: 4,
                background: 'transparent',
                cursor: last ? 'default' : 'pointer',
                color: last ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
                fontWeight: last ? 600 : 400,
                fontSize: 13,
                fontFamily: 'inherit',
                maxWidth: last ? 'min(42vw, 260px)' : 'min(30vw, 180px)',
                flex: '0 1 auto',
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
    </nav>
  );
}
