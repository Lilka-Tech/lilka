import { Toggle } from '@/client/lilka/components/molecules/Toggle/Toggle';
import { useConversationPresentation } from '@/client/lilka/contexts/ConversationPresentationContext';
import { t as uiText } from '@/client/lilka/i18n';

export function ConversationPresentationSettings() {
  const presentation = useConversationPresentation();
  if (!presentation) return null;
  const metricsLabel = uiText('settings.show.generation.metrics.48dcad');
  return (
    <div
      className="lk-form-panel"
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 12,
        maxWidth: 620,
      }}
    >
      <span style={{ fontSize: 13, color: 'var(--lk-fg)' }}>{metricsLabel}</span>
      <Toggle on={presentation.showMetrics} ariaLabel={metricsLabel} onChange={(checked) => presentation.setShowMetrics(checked)} />
    </div>
  );
}
