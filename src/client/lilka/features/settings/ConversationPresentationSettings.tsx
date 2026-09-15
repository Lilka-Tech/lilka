import { useConversationPresentation } from '@/client/lilka/contexts/ConversationPresentationContext';
import { t as uiText } from '@/client/lilka/i18n';

export function ConversationPresentationSettings() {
  const presentation = useConversationPresentation();
  if (!presentation) return null;
  return (
    <section
      aria-label={uiText('settings.conversation.presentation.6ef7d6')}
      style={{
        display: 'grid',
        gap: 10,
        padding: 16,
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
      }}
    >
      <h2 style={{ fontSize: 15, margin: 0 }}>{uiText('settings.conversation.presentation.6ef7d6')}</h2>
      <label className="lk-checkbox-label" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          className="lk-checkbox"
          type="checkbox"
          checked={presentation.showMetrics}
          onChange={(event) => presentation.setShowMetrics(event.target.checked)}
        />

        {uiText('settings.show.generation.metrics.48dcad')}
      </label>
      <p id="conversation-presentation-help" style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-2)' }}>
        {uiText('settings.reasoning.and.tools.are.grouped.in.a.collapsible.activity.dropdown.7f1a2b')}
      </p>
    </section>
  );
}
