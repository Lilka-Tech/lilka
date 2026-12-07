import type { CSSProperties } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { Text } from '@/client/lilka/components/ui/text';

export function ThemePalettePreview({ tokens }: { tokens?: Record<string, string> }) {
  if (!tokens?.['--lk-bg'] || !tokens['--lk-fg'] || !tokens['--lk-accent']) {
    return <p>{uiText('console.visual.preview.unavailable.this.theme.s.colors.are.not.8d0266')}</p>;
  }
  const scopedTokens = Object.fromEntries(Object.entries(tokens).filter(([key]) => key.startsWith('--lk-')));
  return (
    <section
      aria-label={uiText('console.isolated.color.preview.076ef1')}
      style={
        {
          ...scopedTokens,
          color: 'var(--lk-fg)',
          backgroundColor: 'var(--lk-bg)',
          border: '1px solid var(--lk-border)',
          borderRadius: 8,
          overflow: 'hidden',
        } as CSSProperties
      }
    >
      <div style={{ padding: 12, borderBottom: '1px solid var(--lk-border)' }}>{uiText('console.color.preview.does.not.change.the.active.theme.c00b85')}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(80px, 1fr) 3fr', minHeight: 150 }}>
        <div style={{ padding: 12, backgroundColor: 'var(--lk-panel)' }}>
          {uiText('console.project.a29580')}
          <br />
          <Text as="span" tone="accent">Work</Text>
          <br />
          Harness
        </div>
        <div style={{ padding: 16 }}>
          <strong>{uiText('console.sample.conversation.e7189b')}</strong>
          <p>{uiText('console.text.and.surfaces.of.the.installed.theme.57e332')}</p>
          <Text as="span" tone="accent" style={{
            border: '1px solid var(--lk-accent)',
            borderRadius: 6,
            padding: '4px 8px',
          }}>
            {uiText('components.highlight.c8ddc1')}
          </Text>
        </div>
      </div>
    </section>
  );
}
