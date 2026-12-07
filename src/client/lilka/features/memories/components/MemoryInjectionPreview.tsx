import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { memoryCardStyle, memoryLabelStyle, memorySectionTitleStyle } from '../memoryUiShared';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

const previewStyle: CSSProperties = {
  marginTop: 10,
  padding: 12,
  borderRadius: 8,
  border: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg)',
  fontSize: 11.5,
  fontFamily: 'var(--lk-ff-mono)',
  color: 'var(--lk-fg-2)',
  whiteSpace: 'pre-wrap',
  lineHeight: 1.45,
  maxHeight: 280,
  overflowY: 'auto',
};

type MemoryInjectionPreviewProps = {
  projectId?: string | null;
  title?: string;
};

export function MemoryInjectionPreview({ projectId, title = uiText('memories.preview.what.agents.receive.9ef607') }: MemoryInjectionPreviewProps) {
  const [expanded, setExpanded] = useState(false);
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const principal = settings.data?.activeAccountId ?? settings.data?.id;
  const contextQuery = trpc.memoryRouter.buildMemoryContext.useQuery(
    {
      projectId: projectId ?? null,
      query: '',
      expectedPrincipal: principal,
    },
    { enabled: expanded && Boolean(principal), staleTime: 30_000 },
  );

  const context = contextQuery.data?.context?.trim() ?? '';
  const warnings = contextQuery.data?.warnings ?? [];

  return (
    <div style={memoryCardStyle}>
      <Inline gap={8} align="center" wrap>
        <div style={{ flex: '1 1 180px', minWidth: 0 }}>
          <div style={memorySectionTitleStyle}>{title}</div>
          <Text as="div" size={12} tone="muted" style={{ marginTop: 4 }}>
            {uiText('memories.text.injected.into.the.system.prompt.when.these.scopes.6bca94')}
          </Text>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setExpanded((value) => !value)}>
          {expanded ? uiText('components.hide.4f5841') : uiText('memories.show.preview.b656f8')}
        </Button>
      </Inline>

      {expanded && contextQuery.isLoading && <InlineStatus compact>{uiText('memories.building.memory.context.5eb07d')}</InlineStatus>}
      {expanded && contextQuery.isError && <InlineStatus tone="error">{uiText('memories.could.not.build.the.preview.1f2a30')}</InlineStatus>}
      {expanded && !contextQuery.isLoading && !contextQuery.isError && warnings.length > 0 && (
        <InlineStatus tone="warning" style={{ marginTop: 10 }}>
          <strong>{uiText('memories.preview.incomplete')}</strong>
          <ul>
            {warnings.map((warning) => (
              <li key={`${warning.scopeType}:${warning.scopeId}:${warning.reason}`}>{warning.reason}</li>
            ))}
          </ul>
          <div>{uiText('memories.preview.recovery')}</div>
          <Button size="sm" variant="ghost" onClick={() => void contextQuery.refetch()}>
            {uiText('memories.preview.retry')}
          </Button>
        </InlineStatus>
      )}
      {expanded && contextQuery.isError && (
        <Button size="sm" variant="ghost" onClick={() => void contextQuery.refetch()}>
          {uiText('memories.preview.retry')}
        </Button>
      )}
      {expanded && !contextQuery.isLoading && !contextQuery.isError && !context && !warnings.length && (
        <InlineStatus compact style={{ marginTop: 10 }}>
          {uiText('memories.no.active.memory.to.inject.into.this.context.b92411')}
        </InlineStatus>
      )}
      {expanded && context && (
        <>
          <div style={memoryLabelStyle}>{uiText('memory.native.principal')}</div>
          <pre style={previewStyle}>{context}</pre>
        </>
      )}
    </div>
  );
}
