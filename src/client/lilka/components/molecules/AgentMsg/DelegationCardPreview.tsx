import { memo } from 'react';
import { Link } from 'react-router-dom';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';

const cardStyle = {
  marginTop: 8,
  padding: 12,
  border: '1px solid var(--lk-divider)',
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
} as const;
const linkStyle = { fontSize: 12 } as const;

export interface DelegationRenderMarker {
  projectId: string;
  projectName?: string;
  conversationId?: string;
  request?: string;
  status?: string;
}

/** Parses a tool output as a `__lilka_render: 'delegation'` marker. */
export function parseDelegationRenderMarker(output: string | undefined): DelegationRenderMarker | null {
  if (!output) return null;
  try {
    const parsed = JSON.parse(output);
    if (parsed && typeof parsed === 'object' && parsed.__lilka_render === 'delegation' && typeof parsed.projectId === 'string') {
      return {
        projectId: parsed.projectId,
        ...(typeof parsed.projectName === 'string' ? { projectName: parsed.projectName } : {}),
        ...(typeof parsed.conversationId === 'string' ? { conversationId: parsed.conversationId } : {}),
        ...(typeof parsed.request === 'string' ? { request: parsed.request } : {}),
        ...(typeof parsed.status === 'string' ? { status: parsed.status } : {}),
      };
    }
  } catch {
    // Not JSON or not a render marker.
  }
  return null;
}

/** Inline card that links the Lil K-agent chat to the isolated project session. */
export const DelegationCardPreview = memo(function DelegationCardPreview({ projectId, projectName, conversationId, request, status }: DelegationRenderMarker) {
  const sessionUrl = conversationId ? `/projects/${projectId}/work?conversation=${encodeURIComponent(conversationId)}` : `/projects/${projectId}/work`;
  return (
    <Panel as="div" radius={8} style={cardStyle}>
      <Text as="div" size={12} weight={600}>
        {uiText('delegation.title')}
      </Text>
      <Text as="div" size={12} tone="muted">
        {projectName ?? projectId}
      </Text>
      {request ? (
        <Text as="div" size={12}>
          {request}
        </Text>
      ) : null}
      <Text as="div" size={11} tone="muted">
        {uiText('delegation.status')}: {status ?? 'created'}
        {conversationId ? ` · ${conversationId.slice(0, 8)}` : ''}
      </Text>
      <Link to={sessionUrl} style={linkStyle}>
        {uiText('delegation.open')}
      </Link>
    </Panel>
  );
});
