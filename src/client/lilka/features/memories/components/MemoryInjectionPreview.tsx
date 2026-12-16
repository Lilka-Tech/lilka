import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

const previewStyle: CSSProperties = {
  padding: 12,
  borderRadius: 'var(--lk-r-md)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  fontSize: 11,
  fontFamily: 'var(--lk-ff-mono)',
  color: 'var(--lk-fg-2)',
  whiteSpace: 'pre-wrap',
  lineHeight: 1.5,
  maxHeight: 280,
  overflowY: 'auto',
  margin: 0,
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
    <EditorialPanel
      eyebrow="Injeção efetiva"
      title={title}
      description={uiText('memories.text.injected.into.the.system.prompt.when.these.scopes.6bca94')}
      actions={
        <Button size="sm" variant="ghost" onClick={() => setExpanded((value) => !value)}>
          {expanded ? uiText('components.hide.4f5841') : uiText('memories.show.preview.b656f8')}
        </Button>
      }
      flush={!expanded}
    >
      {expanded ? (
        <>
          {contextQuery.isLoading ? <InlineStatus compact>{uiText('memories.building.memory.context.5eb07d')}</InlineStatus> : null}
          {contextQuery.isError ? (
            <>
              <InlineStatus tone="error">{uiText('memories.could.not.build.the.preview.1f2a30')}</InlineStatus>
              <div>
                <Button size="sm" variant="ghost" onClick={() => void contextQuery.refetch()}>
                  {uiText('memories.preview.retry')}
                </Button>
              </div>
            </>
          ) : null}
          {!contextQuery.isLoading && !contextQuery.isError && warnings.length > 0 ? (
            <InlineStatus tone="warning">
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
          ) : null}
          {!contextQuery.isLoading && !contextQuery.isError && !context && !warnings.length ? (
            <InlineStatus compact>{uiText('memories.no.active.memory.to.inject.into.this.context.b92411')}</InlineStatus>
          ) : null}
          {context ? (
            <>
              <span className={editorialStyles.eyebrow}>{uiText('memory.native.principal')}</span>
              <pre style={previewStyle}>{context}</pre>
            </>
          ) : null}
        </>
      ) : null}
    </EditorialPanel>
  );
}
