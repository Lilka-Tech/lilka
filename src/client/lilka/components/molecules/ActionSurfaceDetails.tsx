import { t as uiText } from '@/client/lilka/i18n';
import type { ActionSurfaceActivity } from '@/client/lilka/utils/action-surface-activity';
import { formatProtectedToolPayload } from '@/shared/helpers/presentation-redaction.helper';

/** Inspection is collapsed by default; payloads use the existing secret redaction boundary. */
export function ActionSurfaceDetails({ activity }: { activity: ActionSurfaceActivity }) {
  const { phase, providerId, actionId, detail } = activity.payload;
  return (
    <details aria-label={uiText('runtime.actionSurface.phaseLabel', { phase })} style={{ fontSize: 12, color: 'var(--lk-fg-2)' }}>
      <summary>
        {uiText('runtime.actionSurface.phaseSummary', { phase })}
        {providerId ? ` · ${providerId}` : ''}
        {actionId ? ` · ${actionId}` : ''}
      </summary>
      <pre
        style={{
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          maxHeight: 300,
          overflow: 'auto',
        }}
      >
        {formatProtectedToolPayload(JSON.stringify(detail) ?? '')}
      </pre>
    </details>
  );
}
