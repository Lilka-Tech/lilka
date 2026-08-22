import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import type { ProjectFileOpenTarget } from '@/client/lilka/features/code/hooks/useProjectFileOverlay';

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 10px',
  borderTop: '1px solid var(--lk-border)',
  background: 'color-mix(in oklab, var(--lk-info) 6%, var(--lk-bg-2))',
  color: 'var(--lk-fg-2)',
  fontSize: 11,
  flexShrink: 0,
  minWidth: 0,
};

const labelStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

export interface EditorScopeFooterProps {
  binding: ProjectFileOpenTarget;
  integrating?: boolean;
  onIntegrate?: () => void;
  onViewChanges?: () => void;
}

export function EditorScopeFooter({ binding, integrating = false, onIntegrate, onViewChanges }: EditorScopeFooterProps) {
  const ownerLabel = binding.ownerKind === 'agency_task' ? `task · ${binding.scopeLabel}` : `chat · ${binding.scopeLabel}`;

  return (
    <div style={footerStyle} role="status" aria-live="polite">
      <span style={labelStyle} title={`Alteração pendente no workspace do agente (${ownerLabel})`}>
        Alteração pendente · {ownerLabel}
      </span>
      {onViewChanges ? (
        <Button variant="ghost" size="sm" onClick={onViewChanges}>
          Ver alterações
        </Button>
      ) : null}
      {onIntegrate ? (
        <Button variant="primary" size="sm" disabled={integrating} onClick={onIntegrate}>
          {integrating ? 'Integrando…' : 'Integrar'}
        </Button>
      ) : null}
    </div>
  );
}
