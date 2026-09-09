import type { CSSProperties, ReactNode } from 'react';
import { useEffect } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

export interface FileSystemIconGlyphProps {
  icon?: IconName;
  resolvedIcon?: ResolvedIcon;
  isDirectory: boolean;
  variant?: 'inline' | 'tile';
  selected?: boolean;
  color?: string;
  /** Inline box size in px (glyph scales with it). */
  size?: number;
  style?: CSSProperties;
  children?: ReactNode;
}

const inlineBoxStyle: CSSProperties = {
  width: 14,
  height: 14,
  flex: '0 0 14px',
  display: 'inline-grid',
  placeItems: 'center',
  overflow: 'hidden',
};

const tileBoxStyle: CSSProperties = {
  width: 64,
  height: 80,
  minWidth: 64,
  minHeight: 80,
  borderRadius: 8,
  display: 'grid',
  placeItems: 'center',
  position: 'relative',
  boxShadow: 'var(--lk-sh-2, 0 1px 2px rgba(0,0,0,.12))',
  border: '1px solid var(--lk-border)',
  overflow: 'hidden',
};

const injectedFontFaces = new Set<string>();

function iconFromLabel(label: string | undefined, isDirectory: boolean): IconName {
  if (!label) return isDirectory ? 'Folder' : 'File';
  const normalized = label.toLowerCase();
  if (normalized.includes('folder')) return 'Folder';
  if (normalized.includes('git')) return 'Git';
  if (normalized.includes('database') || normalized.includes('db')) return 'DB';
  if (normalized.includes('terminal')) return 'Terminal';
  if (normalized.includes('settings')) return 'Settings';
  if (normalized.includes('model')) return 'Model';
  if (normalized.includes('prompt')) return 'Prompt';
  if (normalized.includes('web')) return 'Web';
  if (normalized.includes('hash')) return 'Hash';
  if (normalized.includes('code')) return 'Code';
  return isDirectory ? 'Folder' : 'File';
}

function injectFontFace(icon: ResolvedIcon): void {
  if (icon.type !== 'font' || !icon.fontFamily || !icon.fontSrc) return;
  const key = `${icon.fontFamily}:${icon.fontSrc}`;
  if (injectedFontFaces.has(key)) return;
  const style = document.createElement('style');
  style.dataset.lilkaIconFont = key;
  style.textContent = `@font-face{font-family:"${icon.fontFamily.replace(/"/g, '')}";src:url("${icon.fontSrc}")${
    icon.fontFormat ? ` format("${icon.fontFormat}")` : ''
  };font-weight:${icon.fontWeight ?? 'normal'};font-style:${icon.fontStyle ?? 'normal'};}`;
  document.head.appendChild(style);
  injectedFontFaces.add(key);
}

function decodeFontCharacter(character: string): string {
  const match = character.match(/^\\([0-9a-f]{1,6})$/i);
  return match ? String.fromCodePoint(Number.parseInt(match[1], 16)) : character;
}

export function FileSystemIconGlyph({
  icon,
  resolvedIcon,
  isDirectory,
  variant = 'inline',
  selected = false,
  color,
  size,
  style,
  children,
}: FileSystemIconGlyphProps) {
  const resolvedColor = color ?? (isDirectory ? 'var(--lk-accent)' : 'var(--lk-fg-4)');
  const fallbackIcon = icon ?? iconFromLabel(resolvedIcon?.label, isDirectory);
  const inlineBoxSize = size ?? 14;
  const resolvedIconSize = variant === 'tile' ? 30 : Math.max(12, inlineBoxSize - 2);
  const iconLabel = resolvedIcon?.label?.trim() || (isDirectory ? uiText('components.folder.ea6752') : uiText('components.file.aaf389'));

  useEffect(() => {
    if (resolvedIcon) injectFontFace(resolvedIcon);
  }, [resolvedIcon]);

  const glyph =
    (resolvedIcon?.type === 'svg' || resolvedIcon?.type === 'image') && resolvedIcon.src ? (
      <img src={resolvedIcon.src} alt="" style={{ width: resolvedIconSize, height: resolvedIconSize, objectFit: 'contain', display: 'block' }} />
    ) : resolvedIcon?.type === 'font' && resolvedIcon.character ? (
      <span
        aria-hidden="true"
        style={{
          fontFamily: resolvedIcon.fontFamily ? `"${resolvedIcon.fontFamily}", var(--lk-ff-mono)` : 'var(--lk-ff-mono)',
          fontSize: resolvedIconSize,
          lineHeight: 1,
          color: resolvedIcon.fontSrc ? resolvedColor : undefined,
        }}
      >
        {decodeFontCharacter(resolvedIcon.character)}
      </span>
    ) : (
      <Icon name={fallbackIcon} size={variant === 'tile' ? 'lg' : 'sm'} style={{ width: resolvedIconSize, height: resolvedIconSize }} />
    );

  if (variant === 'tile') {
    const tileStyle: CSSProperties = {
      ...tileBoxStyle,
      background: selected ? 'var(--lk-accent-soft)' : 'var(--lk-bg-3)',
      borderColor: selected ? 'var(--lk-accent)' : 'var(--lk-border)',
      color: resolvedColor,
      ...style,
    };

    if (children) {
      return (
        <div title={iconLabel} style={tileStyle}>
          {glyph}
          {children}
        </div>
      );
    }

    return (
      <div role="img" aria-label={iconLabel} title={iconLabel} style={tileStyle}>
        {glyph}
      </div>
    );
  }

  return (
    <span
      style={{ ...inlineBoxStyle, width: inlineBoxSize, height: inlineBoxSize, flex: `0 0 ${inlineBoxSize}px`, color: resolvedColor, ...style }}
      aria-hidden="true"
      title={iconLabel}
    >
      {glyph}
    </span>
  );
}
