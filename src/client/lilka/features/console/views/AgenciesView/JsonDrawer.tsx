import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { DrawerShell } from '@/client/lilka/features/chat/components/DrawerShell';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { Text } from '@/client/lilka/components/ui/text';

export interface JsonDrawerProps {
  agencyId: string;
  onClose: () => void;
}

/**
 * JsonDrawer — read-only snapshot of the current agency flow (agency meta +
 * steps) serialized as JSON. Pairs the `JSON` toolbar button in AgenciesView.
 * Fetches the same queries the editor already uses so React Query dedupes.
 */
export function JsonDrawer({ agencyId, onClose }: JsonDrawerProps) {
  return (
    <DrawerShell
      title={uiText('console.agency.json.snapshot.7d43bc')}
      icon="Code"
      ariaLabel={uiText('console.agency.json.snapshot.7d43bc')}
      closeBackdropLabel={uiText('console.close.agency.json.snapshot.a1a062')}
      onClose={onClose}
    >
      <JsonPanel agencyId={agencyId} onClose={onClose} />
    </DrawerShell>
  );
}

export function JsonPanel({ agencyId }: JsonDrawerProps) {
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId });
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  const json = useMemo(() => {
    if (!agencyQuery.data) return '';
    const snapshot = {
      agency: agencyQuery.data,
      steps: stepsQuery.data ?? [],
    };
    return JSON.stringify(snapshot, null, 2);
  }, [agencyQuery.data, stepsQuery.data]);

  const handleCopy = async () => {
    if (!json) return;
    setCopyError(false);
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      setCopyError(true);
      return;
    }
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopyError(true);
    }
  };

  return (
    <>
      <div
        style={{
          padding: 12,
          borderBottom: '1px solid var(--lk-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <Text as="span" size={12} tone="muted" leading={1.45} style={{ minWidth: 0 }}>
          {uiText('console.read.only.snapshot.of.the.current.agency.and.its.490b46')}
        </Text>
        <Button size="sm" leftIcon={<Icon name="Copy" size="sm" />} onClick={handleCopy} disabled={!json || agencyQuery.isLoading || stepsQuery.isLoading}>
          {copied ? uiText('components.snapshot.copied.ecda94') : uiText('console.copy.snapshot.1316c6')}
        </Button>
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: 16, background: 'var(--lk-bg-2)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {copyError && (
          <InlineStatus tone="warning" icon="Flag" compact>
            {uiText('console.the.browser.blocked.automatic.copying.select.the.json.in.94b7ed')}
          </InlineStatus>
        )}
        {(agencyQuery.isLoading || stepsQuery.isLoading) && (
          <InlineStatus tone="info" icon="Refresh" compact>
            {uiText('console.loading.the.agency.and.its.steps.to.build.the.1e96b2')}
          </InlineStatus>
        )}
        {(agencyQuery.isError || stepsQuery.isError) && (
          <EmptyState
            icon="Code"
            title={uiText('console.could.not.build.the.snapshot.984720')}
            description={uiText('console.the.agency.or.its.steps.did.not.respond.close.7442f6')}
            tone="error"
            density="inline"
            role="alert"
          />
        )}
        {json && (
          <pre
            style={{
              margin: 0,
              fontFamily: 'var(--lk-ff-mono)',
              fontSize: 12,
              lineHeight: 1.55,
              color: 'var(--lk-fg)',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              overflow: 'auto',
              minWidth: 0,
            }}
          >
            {json}
          </pre>
        )}
      </div>
    </>
  );
}
