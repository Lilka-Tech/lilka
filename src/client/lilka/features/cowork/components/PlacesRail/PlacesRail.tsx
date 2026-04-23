/** biome-ignore-all lint/style/useNamingConvention: PascalCase keys mirror the iconMap vocabulary intentionally */
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import type { SmartFolder } from '../../types';

export interface PlaceItem {
  /** Display name. */
  name: string;
  /** Icon name from the iconMap. Unknown strings fall back to `Folder`. */
  icon: IconName;
  /** Optional count badge rendered in monospace. */
  count?: number;
  /** Accent tint — used for the "Por organizar" smart folder. */
  accent?: boolean;
  /** When true, rendered as the selected place. */
  active?: boolean;
  onSelect?: () => void;
}

export interface PlacesRailProps {
  smartFolders: SmartFolder[];
  /** Segments of the folder currently open (for highlighting the matching favorite). */
  activePathSegments: string[];
  /** Called with a leading-segment set when the user picks a favorite. */
  onNavigate: (segments: string[]) => void;
  /** Called when the user picks a smart-folder entry. Receives the raw DTO `kind` (e.g. `duplicates`). */
  onSmartFolderSelect?: (kind: string) => void;
  /** Currently active smart-folder kind, if any (for highlighting). */
  activeSmartFolderKind?: string | null;
}

const asideStyle: CSSProperties = {
  width: 196,
  flexShrink: 0,
  background: 'color-mix(in oklab, var(--lk-bg-2) 82%, transparent)',
  backdropFilter: 'blur(12px) saturate(140%)',
  WebkitBackdropFilter: 'blur(12px) saturate(140%)',
  borderRight: '1px solid color-mix(in oklab, var(--lk-border) 70%, transparent)',
  padding: 12,
  overflowY: 'auto',
  transition: 'background 180ms ease, border-color 180ms ease',
};

const groupHeaderStyle: CSSProperties = {
  fontSize: 10,
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
  color: 'var(--lk-fg-4)',
  fontWeight: 700,
  padding: '8px 6px 4px',
  marginBottom: 2,
};

interface FavoriteDefinition {
  name: string;
  icon: IconName;
  /** Segments that point at this favorite (used for both navigation and active-match). */
  segments: string[];
}

/**
 * Canonical "Favoritos" entries. Exposed as a constant so the tail logic
 * (active-match by deep-equal of segments) stays trivial.
 */
const FAVORITES: FavoriteDefinition[] = [
  { name: 'Recentes', icon: 'Clock', segments: ['~'] },
  { name: 'Downloads', icon: 'Download', segments: ['~', 'Downloads'] },
  { name: 'Documentos', icon: 'File', segments: ['~', 'Documents'] },
  { name: 'Projetos', icon: 'Folder', segments: ['~', 'Projects'] },
  { name: 'Desktop', icon: 'Box', segments: ['~', 'Desktop'] },
];

/** Deep-equal segment comparison for the active-highlight. */
function segmentsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

/**
 * Map a backend smart-folder icon hint (free-form string) to an `IconName`.
 * Unknown names fall back to `Folder`. The SmartFolder DTO lets the backend
 * nudge the icon without forcing it through the iconMap vocabulary.
 */
function resolveSmartIcon(hint: string | undefined): IconName {
  if (!hint) return 'Folder';
  // Try exact match first (DTO authors may already ship iconMap keys).
  if (hint in iconMapKeys) return hint as IconName;
  const lc = hint.toLowerCase();
  if (lc.includes('dup')) return 'Copy';
  if (lc.includes('screen')) return 'Eye';
  if (lc.includes('receipt') || lc.includes('recibo') || lc.includes('dinheiro') || lc.includes('money')) return 'Dollar';
  if (lc.includes('spark') || lc.includes('ia') || lc.includes('ai')) return 'Sparkles';
  if (lc.includes('clock') || lc.includes('recent')) return 'Clock';
  if (lc.includes('download')) return 'Download';
  if (lc.includes('image') || lc.includes('photo') || lc.includes('foto')) return 'Eye';
  return 'Folder';
}

// Tiny runtime mirror of `iconMap` keys — avoids importing the whole registry
// just to run a `hint in` check. The iconMap keys are added here as needed.
// (Kept as a set-like record of booleans so it tree-shakes cleanly.)
const iconMapKeys: Readonly<Partial<Record<IconName, true>>> = {
  Folder: true,
  Download: true,
  Sparkles: true,
  Copy: true,
  Eye: true,
  Dollar: true,
  Clock: true,
  File: true,
  Box: true,
};

/**
 * PlacesRail — 180px Finder-like left rail with Favoritos + "Smart folders ·
 * IA" groups. Favorites are hard-coded; smart folders come from
 * `coworkRouter.smartFolders`.
 * Mirrors mock cowork-mode.jsx:52-66 + `PlaceGroup` (160-182).
 */
export function PlacesRail({ smartFolders, activePathSegments, onNavigate, onSmartFolderSelect, activeSmartFolderKind = null }: PlacesRailProps) {
  return (
    <aside style={asideStyle} aria-label="Lugares">
      <PlaceGroup label="Favoritos">
        {FAVORITES.map((fav) => (
          <PlaceButton
            key={fav.name}
            item={{
              name: fav.name,
              icon: fav.icon,
              active: activeSmartFolderKind == null && segmentsEqual(fav.segments, activePathSegments),
              onSelect: () => onNavigate(fav.segments),
            }}
          />
        ))}
      </PlaceGroup>

      {smartFolders.length > 0 && (
        <PlaceGroup label="Smart folders · IA">
          {smartFolders.map((sf) => (
            <PlaceButton
              key={sf.name}
              item={{
                name: sf.name,
                icon: resolveSmartIcon(sf.icon),
                // Suppress badge when the count is zero — a "0" next to a
                // smart folder reads as "we checked and found nothing",
                // which is not what we mean for stub filters.
                count: sf.count > 0 ? sf.count : undefined,
                accent: sf.kind === 'unorganized' || sf.kind === 'to-organize',
                active: activeSmartFolderKind === sf.kind,
                onSelect: onSmartFolderSelect ? () => onSmartFolderSelect(sf.kind) : undefined,
              }}
            />
          ))}
        </PlaceGroup>
      )}
    </aside>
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
  return (
    <button
      type="button"
      onClick={item.onSelect}
      disabled={!item.onSelect}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '6px 8px',
        paddingLeft: item.active ? 6 : 8,
        borderRadius: 6,
        border: 0,
        borderLeft: item.active ? '2px solid var(--lk-accent)' : '2px solid transparent',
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
    >
      <Icon name={item.icon} size="sm" style={{ color: item.accent ? 'var(--lk-accent)' : item.active ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
      <span style={{ flex: 1 }}>{item.name}</span>
      {item.count != null && <span style={{ fontSize: 10, color: 'var(--lk-fg-4)', fontFamily: 'var(--lk-ff-mono)' }}>{item.count}</span>}
    </button>
  );
}
