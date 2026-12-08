import { Toggle } from '@/client/lilka/components/molecules/Toggle/Toggle';
import { Text } from '@/client/lilka/components/ui/text';
import { useConversationPresentation } from '@/client/lilka/contexts/ConversationPresentationContext';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ConversationPresentationSettings.module.css';

export function ConversationPresentationSettings() {
  const presentation = useConversationPresentation();
  if (!presentation) return null;
  const metricsLabel = uiText('settings.show.generation.metrics.48dcad');
  return (
    <div className={`lk-form-panel ${styles.row}`}>
      <Text as="span" size={13} tone="default">
        {metricsLabel}
      </Text>
      <Toggle on={presentation.showMetrics} ariaLabel={metricsLabel} onChange={(checked) => presentation.setShowMetrics(checked)} />
    </div>
  );
}
