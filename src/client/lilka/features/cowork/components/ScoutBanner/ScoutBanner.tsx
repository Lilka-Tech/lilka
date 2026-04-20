import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export interface ScoutBannerProps {
  /** Short natural-language summary computed by the backend `SmartHintService`. */
  hint: string;
  onApplyAll?: () => void;
  onReview?: () => void;
  /** Disables the primary CTA while the applyAll mutation is in flight. */
  isApplying?: boolean;
  /** Number of suggestions — used to disable both buttons when zero. */
  suggestionCount?: number;
}

const wrapperStyle: CSSProperties = {
  display: 'flex',
  gap: 10,
  alignItems: 'center',
  padding: 12,
  marginBottom: 16,
  background: 'var(--lk-accent-soft)',
  border: '1px solid var(--lk-accent)',
  borderRadius: 10,
};

const glyphStyle: CSSProperties = {
  width: 28,
  height: 28,
  borderRadius: 6,
  background: 'var(--lk-accent)',
  color: '#fff',
  display: 'grid',
  placeItems: 'center',
  flexShrink: 0,
};

/**
 * ScoutBanner — top-of-grid banner summarising what Scout found in this
 * folder. Rendered only when `listFolderEnriched` returns a `smartHint` on
 * the response (the backend omits it for empty/trivial folders).
 * Mirrors mock cowork-mode.jsx:71-85.
 */
export function ScoutBanner({ hint, onApplyAll, onReview, isApplying = false, suggestionCount }: ScoutBannerProps) {
  const hasSuggestions = suggestionCount == null || suggestionCount > 0;
  return (
    <div style={wrapperStyle} role="status">
      <div style={glyphStyle}>
        <Icon name="Sparkles" size="sm" />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--lk-accent)' }}>Scout analisou esta pasta</div>
        <div style={{ fontSize: 12, color: 'var(--lk-fg-2)', marginTop: 2 }}>{hint}</div>
      </div>
      <Button size="sm" onClick={onApplyAll} disabled={isApplying || !hasSuggestions} leftIcon={<Icon name="Check" size="sm" />}>
        {isApplying ? 'Aplicando…' : suggestionCount != null ? `Aplicar tudo (${suggestionCount})` : 'Aplicar tudo'}
      </Button>
      <Button size="sm" variant="ghost" onClick={onReview} disabled={isApplying || !hasSuggestions}>
        Revisar
      </Button>
    </div>
  );
}
