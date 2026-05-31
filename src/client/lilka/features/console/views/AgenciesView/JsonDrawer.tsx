// @ts-nocheck
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { DrawerShell } from '@/client/lilka/features/chat/components/DrawerShell';
import { trpc } from '@/client/lilka/service';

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
    <DrawerShell title="Snapshot JSON" icon="Code" ariaLabel="Snapshot JSON da agência" closeBackdropLabel="Fechar snapshot JSON" onClose={onClose}>
      <JsonPanel agencyId={agencyId} onClose={onClose} />
    </DrawerShell>
  );
}

export function JsonPanel({ agencyId }: JsonDrawerProps) {
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId });
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId);
  const [copied, setCopied] = useState(false);

  const json = useMemo(() => {
    if (!agencyQuery.data) return '';
    const snapshot = {
      agency: agencyQuery.data,
      steps: stepsQuery.data ?? [],
    };
    return JSON.stringify(snapshot, null, 2);
  }, [agencyQuery.data, stepsQuery.data]);

  const handleCopy = async () => {
    if (!json || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked — fall through */
    }
  };

  return (
    <>
      <div style={{ padding: 12, borderBottom: '1px solid var(--lk-border)', display: 'flex', justifyContent: 'flex-end' }}>
        <Button size="sm" leftIcon={<Icon name="Copy" size="sm" />} onClick={handleCopy} disabled={!json}>
          {copied ? 'Copiado' : 'Copiar'}
        </Button>
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: 16, background: 'var(--lk-bg-2)' }}>
        {(agencyQuery.isLoading || stepsQuery.isLoading) && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando snapshot…</div>}
        {json && (
          <pre
            style={{
              margin: 0,
              fontFamily: 'var(--lk-ff-mono)',
              fontSize: 12,
              lineHeight: 1.55,
              color: 'var(--lk-fg)',
              whiteSpace: 'pre',
              overflow: 'auto',
            }}
          >
            {json}
          </pre>
        )}
      </div>
    </>
  );
}
