import type { CSSProperties } from 'react';

export function ThemePalettePreview({ tokens }: { tokens?: Record<string, string> }) {
  if (!tokens?.['--lk-bg'] || !tokens['--lk-fg'] || !tokens['--lk-accent']) {
    return <p>Prévia visual indisponível: as cores deste tema não estão disponíveis localmente. Você pode consultar os detalhes sem aplicar a aparência.</p>;
  }
  const scopedTokens = Object.fromEntries(Object.entries(tokens).filter(([key]) => key.startsWith('--lk-')));
  return (
    <section
      aria-label="Prévia isolada de cores"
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
      <div style={{ padding: 12, borderBottom: '1px solid var(--lk-border)' }}>Prévia de cores · sem alterar o tema ativo</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(80px, 1fr) 3fr', minHeight: 150 }}>
        <div style={{ padding: 12, backgroundColor: 'var(--lk-panel)' }}>
          Projeto
          <br />
          <span style={{ color: 'var(--lk-accent)' }}>Work</span>
          <br />
          Harness
        </div>
        <div style={{ padding: 16 }}>
          <strong>Conversa de exemplo</strong>
          <p>Texto e superfícies do tema instalado.</p>
          <span style={{ border: '1px solid var(--lk-accent)', color: 'var(--lk-accent)', borderRadius: 6, padding: '4px 8px' }}>Destaque</span>
        </div>
      </div>
    </section>
  );
}
