// @ts-nocheck
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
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
    <DrawerShell
      title="Snapshot JSON da agência"
      icon="Code"
      ariaLabel="Snapshot JSON da agência"
      closeBackdropLabel="Fechar snapshot JSON da agência"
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
        <span style={{ minWidth: 0, color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.45 }}>Snapshot somente leitura da agência atual e suas etapas.</span>
        <Button size="sm" leftIcon={<Icon name="Copy" size="sm" />} onClick={handleCopy} disabled={!json || agencyQuery.isLoading || stepsQuery.isLoading}>
          {copied ? 'Snapshot copiado' : 'Copiar snapshot'}
        </Button>
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: 16, background: 'var(--lk-bg-2)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {copyError && (
          <InlineStatus tone="warning" icon="Flag" compact>
            O navegador bloqueou a cópia automática. Selecione o JSON no painel e copie manualmente.
          </InlineStatus>
        )}
        {(agencyQuery.isLoading || stepsQuery.isLoading) && (
          <InlineStatus tone="info" icon="Refresh" compact>
            Carregando agência e etapas para montar o snapshot.
          </InlineStatus>
        )}
        {(agencyQuery.isError || stepsQuery.isError) && (
          <EmptyState
            icon="Code"
            title="Não foi possível montar o snapshot"
            description="A agência ou suas etapas não responderam. Feche o painel e abra a agência novamente para repetir a consulta."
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
