import { t as uiText } from '@/client/lilka/i18n';
import type { ActionSurfaceActivity } from '@/client/lilka/utils/action-surface-activity';
import { formatProtectedToolPayload } from '@/shared/helpers/presentation-redaction.helper';
import styles from './ActionSurfaceDetails.module.css';

/** Inspection is collapsed by default; payloads use the existing secret redaction boundary. */
export function ActionSurfaceDetails({ activity }: { activity: ActionSurfaceActivity }) {
  const { phase, providerId, actionId, detail } = activity.payload;
  return (
    <details aria-label={uiText('runtime.actionSurface.phaseLabel', { phase })} className={styles.details}>
      <summary>
        {uiText('runtime.actionSurface.phaseSummary', { phase })}
        {providerId ? ` · ${providerId}` : ''}
        {actionId ? ` · ${actionId}` : ''}
      </summary>
      <pre
        className={styles.payload}
      >
        {formatProtectedToolPayload(JSON.stringify(detail) ?? '')}
      </pre>
    </details>
  );
}
