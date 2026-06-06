/** biome-ignore-all lint/style/useNamingConvention: PascalCase keys mirror the iconMap vocabulary intentionally */
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import type { CoworkFolderFavorite } from '../../coworkPreferences';

export interface PlaceItem {
  /** Display name. */
  name: string;
  /** Icon name from the iconMap. Unknown strings fall back to `Folder`. */
  icon: IconName;
  /** Optional count badge rendered in monospace. */
  count?: number;
  /** Accent tint for highlighted places. */
  accent?: boolean;
  /** When true, rendered as the selected place. */
  active?: boolean;
  resolvedIcon?: ResolvedIcon;
  onSelect?: () => void;
  onContextMenu?: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}

export interface PlacesRailProps {
  /** Segments of the folder currently open (for highlighting the matching favorite). */
  activePathSegments: string[];
  /** Called with a leading-segment set when the user picks a favorite. */
  onNavigate: (segments: string[]) => void;
  favorites: CoworkFolderFavorite[];
  favoriteIconFor?: (favorite: CoworkFolderFavorite, isOpen: boolean) => IconName;
  favoriteResolvedIconFor?: (favorite: CoworkFolderFavorite) => ResolvedIcon | undefined;
  headerAccessory?: ReactNode;
  onFavoriteContextMenu?: (favorite: CoworkFolderFavorite, event: ReactMouseEvent<HTMLButtonElement>) => void;
}

const asideStyle: CSSProperties = {
  padding: 12,
  overflowY: 'auto',
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  transition: 'background 180ms ease, border-color 180ms ease',
};

const groupHeaderStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  fontWeight: 650,
  padding: '8px 6px 6px',
};

const emptyFavoriteStyle: CSSProperties = {
  padding: '8px',
  color: 'var(--lk-fg-3)',
  fontSize: 12,
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
};

/** Deep-equal segment comparison for the active-highlight. */
function segmentsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

/**
 * PlacesRail — Finder-like left rail with pinned places and user-managed
 * favorites.
 */
export function PlacesRail({
  activePathSegments,
  onNavigate,
  favorites,
  favoriteIconFor,
  favoriteResolvedIconFor,
  headerAccessory,
  onFavoriteContextMenu,
}: PlacesRailProps) {
  return (
    <WorkspaceSidebar title="Cowork" icon="Cowork" ariaLabel="Lugares" width={260} minWidth={232} headerAccessory={headerAccessory}>
      <div style={asideStyle}>
        <PlaceGroup label="Favoritos">
          {favorites.length === 0 ? (
            <div style={emptyFavoriteStyle} role="status">
              Fixe pastas para voltar a elas rapidamente.
            </div>
          ) : (
            favorites.map((fav) => {
              const active = segmentsEqual(fav.segments, activePathSegments);
              return (
                <PlaceButton
                  key={fav.segments.join('/')}
                  item={{
                    name: fav.name,
                    icon: favoriteIconFor?.(fav, active) ?? fav.icon,
                    resolvedIcon: favoriteResolvedIconFor?.(fav),
                    active,
                    onSelect: () => onNavigate(fav.segments),
                    onContextMenu: onFavoriteContextMenu ? (event) => onFavoriteContextMenu(fav, event) : undefined,
                  }}
                />
              );
            })
          )}
        </PlaceGroup>
      </div>
    </WorkspaceSidebar>
  );
}

function PlaceGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={groupHeaderStyle}>{label}</div>
      {children}
    </div>
  );
}

function PlaceButton({ item }: { item: PlaceItem }) {
  const color = item.accent ? 'var(--lk-accent)' : item.active ? 'var(--lk-fg)' : 'var(--lk-fg-2)';
  const buttonTitle = item.count != null ? `${item.name} (${item.count})` : item.name;
  return (
    <button
      type="button"
      onClick={item.onSelect}
      onContextMenu={item.onContextMenu}
      disabled={!item.onSelect}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        minHeight: 44,
        padding: '8px',
        borderRadius: 6,
        border: item.active ? '1px solid var(--lk-accent)' : '1px solid transparent',
        background: item.active ? 'color-mix(in oklab, var(--lk-accent) 10%, transparent)' : 'transparent',
        color,
        cursor: item.onSelect ? 'pointer' : 'default',
        textAlign: 'left',
        fontSize: 12,
        fontWeight: item.active ? 600 : 400,
        transition: 'background 140ms ease, color 140ms ease, transform 80ms ease, border-color 140ms ease',
      }}
      onMouseEnter={(e) => {
        if (item.onSelect && !item.active) {
          e.currentTarget.style.background = 'color-mix(in oklab, var(--lk-fg) 5%, transparent)';
          e.currentTarget.style.color = 'var(--lk-fg)';
        }
      }}
      onMouseLeave={(e) => {
        if (!item.active) {
          e.currentTarget.style.background = 'transparent';
          e.currentTarget.style.color = color;
        }
      }}
      onMouseDown={(e) => {
        if (item.onSelect) e.currentTarget.style.transform = 'scale(0.97)';
      }}
      onMouseUp={(e) => {
        e.currentTarget.style.transform = 'scale(1)';
      }}
      aria-current={item.active ? 'page' : undefined}
      aria-label={item.active ? `${item.name}, lugar aberto` : `Abrir ${item.name}`}
      title={buttonTitle}
    >
      <FileSystemIconGlyph
        icon={item.icon}
        resolvedIcon={item.resolvedIcon}
        isDirectory
        color={item.accent ? 'var(--lk-accent)' : item.active ? 'var(--lk-accent)' : 'var(--lk-fg-3)'}
      />
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</span>
      {item.count != null && (
        <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', fontFamily: 'var(--lk-ff-mono)', flex: '0 0 auto' }} aria-hidden="true">
          {item.count}
        </span>
      )}
    </button>
  );
}
