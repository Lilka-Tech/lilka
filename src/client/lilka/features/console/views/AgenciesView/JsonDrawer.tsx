import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';

export interface JsonDrawerProps {
  agencyId: string;
  onClose: () => void;
}

const backdropStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  justifyContent: 'flex-end',
  zIndex: 60,
};

const panelStyle: CSSProperties = {
  width: 560,
  maxWidth: '95vw',
  height: '100%',
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: 'var(--lk-sh-pop)',
  position: 'relative',
  zIndex: 1,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

/**
 * JsonDrawer — read-only snapshot of the current agency flow (agency meta +
 * steps) serialized as JSON. Pairs the `JSON` toolbar button in AgenciesView.
 * Fetches the same queries the editor already uses so React Query dedupes.
 */
export function JsonDrawer({ agencyId, onClose }: JsonDrawerProps) {
  return (
    <div style={backdropStyle}>
      <button type="button" aria-label="Fechar snapshot JSON" onClick={onClose} style={backdropButtonStyle} />
      <div style={panelStyle} role="dialog" aria-modal="true" aria-label="Snapshot JSON da agência">
        <JsonPanel agencyId={agencyId} onClose={onClose} />
      </div>
    </div>
  );
}

export function JsonPanel({ agencyId, onClose }: JsonDrawerProps) {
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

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
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
        <Icon name="Code" size="sm" />
        <div style={{ fontWeight: 600, fontSize: 13 }}>Snapshot JSON</div>
        <div style={{ flex: 1 }} />
        <Button size="sm" leftIcon={<Icon name="Copy" size="sm" />} onClick={handleCopy} disabled={!json}>
          {copied ? 'Copiado' : 'Copiar'}
        </Button>
        {onClose && <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label="Fechar" />}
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
