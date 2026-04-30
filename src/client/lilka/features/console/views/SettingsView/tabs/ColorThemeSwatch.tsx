import type { CSSProperties } from 'react';

export interface ColorThemeSwatchProps {
  preview?: { background?: string; foreground?: string; accent?: string };
  size?: number;
}

const containerStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 3,
  flexShrink: 0,
};

export function ColorThemeSwatch({ preview, size = 12 }: ColorThemeSwatchProps) {
  if (!preview?.background && !preview?.foreground && !preview?.accent) {
    return null;
  }

  const dotStyle = (color: string | undefined): CSSProperties => ({
    width: size,
    height: size,
    borderRadius: '50%',
    background: color ?? 'var(--lk-fg-4)',
    border: '1px solid var(--lk-border)',
    flexShrink: 0,
  });

  return (
    <span style={containerStyle} aria-hidden="true">
      {preview?.background ? <span style={dotStyle(preview.background)} title="Background" /> : null}
      {preview?.foreground ? <span style={dotStyle(preview.foreground)} title="Foreground" /> : null}
      {preview?.accent ? <span style={dotStyle(preview.accent)} title="Accent" /> : null}
    </span>
  );
}
