import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { EnrichedFile } from '../../types';

export interface ReviewDrawerProps {
  /** Files enriched with a Scout classification suggestion. */
  candidates: EnrichedFile[];
  onClose: () => void;
  /**
   * Called when the user confirms the accepted subset. Receives only the
   * files the user ticked. No-op by default so callers can wire a real
   * `applyBatch` mutation when the backend exposes one.
   */
  onApply?: (accepted: EnrichedFile[]) => void;
  /** Pending applied state; disables the confirm button. */
  isApplying?: boolean;
}

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 9600,
  display: 'flex',
  justifyContent: 'flex-end',
  background: 'rgba(0,0,0,.35)',
};

const drawerStyle: CSSProperties = {
  width: 420,
  maxWidth: '90vw',
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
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

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: 12,
  borderBottom: '1px solid var(--lk-border)',
};

const bodyStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: 12,
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  padding: '8px 10px',
  borderBottom: '1px solid var(--lk-border)',
};

const footerStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  padding: 12,
  borderTop: '1px solid var(--lk-border)',
};

/**
 * ReviewDrawer — right-side drawer that lists every Scout suggestion for
 * the current folder. Each row has an accept/reject checkbox; the footer
 * applies only the accepted subset.
 *
 * No network side effects unless `onApply` is supplied — the drawer is a
 * thin presenter on top of the already-fetched `EnrichedFile[]`.
 */
export function ReviewDrawer({ candidates, onClose, onApply, isApplying = false }: ReviewDrawerProps) {
  const [accepted, setAccepted] = useState<Set<string>>(() => new Set());
  const [isConfirming, setIsConfirming] = useState(false);
  const candidateSignature = useMemo(() => candidates.map((c) => c.path).join('\0'), [candidates]);

  useEffect(() => {
    // When the candidate list changes (e.g. the user navigated), reset to
    // no selection so files are never moved by default.
    void candidateSignature;
    setAccepted(new Set());
    setIsConfirming(false);
  }, [candidateSignature]);

  const toggle = (path: string) => {
    setIsConfirming(false);
    setAccepted((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const acceptedList = useMemo(() => candidates.filter((c) => accepted.has(c.path)), [candidates, accepted]);
  const allSelected = acceptedList.length === candidates.length && candidates.length > 0;
  const noneSelected = acceptedList.length === 0;
  const handleApplyClick = () => {
    if (!onApply || noneSelected || isApplying) return;
    if (!isConfirming) {
      setIsConfirming(true);
      return;
    }
    onApply(acceptedList);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isApplying) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isApplying, onClose]);

  return (
    <div style={overlayStyle}>
      <button
        type="button"
        aria-label="Fechar revisão de sugestões"
        onClick={() => {
          if (!isApplying) onClose();
        }}
        disabled={isApplying}
        style={backdropButtonStyle}
      />
      <aside style={drawerStyle} aria-label="Revisar sugestões do Scout" role="dialog">
        <div style={headerStyle}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>Revisar sugestões</div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 }}>
              {candidates.length === 0
                ? 'Nenhuma sugestão nesta pasta.'
                : `${acceptedList.length} de ${candidates.length} selecionada${candidates.length === 1 ? '' : 's'}`}
            </div>
          </div>
          <Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Fechar" disabled={isApplying}>
            <Icon name="X" size="sm" />
          </Button>
        </div>

        {candidates.length > 1 && (
          <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--lk-border)', display: 'flex', gap: 6 }}>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setAccepted(new Set(candidates.map((c) => c.path)));
                setIsConfirming(false);
              }}
              disabled={allSelected || isApplying}
            >
              Selecionar todas
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setAccepted(new Set());
                setIsConfirming(false);
              }}
              disabled={noneSelected || isApplying}
            >
              Limpar
            </Button>
          </div>
        )}

        <div style={bodyStyle}>
          {candidates.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12 }}>Sem sugestões para revisar.</div>
          ) : (
            candidates.map((c) => {
              const checked = accepted.has(c.path);
              return (
                <label key={c.path} style={{ ...rowStyle, cursor: isApplying ? 'default' : 'pointer' }}>
                  <input type="checkbox" checked={checked} onChange={() => toggle(c.path)} disabled={isApplying} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{ fontSize: 12.5, color: 'var(--lk-fg)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      title={c.name}
                    >
                      {c.name}
                    </div>
                    {c.classification?.suggested && <div style={{ fontSize: 11, color: 'var(--lk-accent)', marginTop: 2 }}>→ {c.classification.suggested}</div>}
                    {c.classification?.reason && <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>{c.classification.reason}</div>}
                  </div>
                </label>
              );
            })
          )}
        </div>

        <div style={footerStyle}>
          {isConfirming && (
            <div style={{ flex: 1, fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.35 }}>
              Confirme para mover {acceptedList.length} arquivo{acceptedList.length === 1 ? '' : 's'}.
            </div>
          )}
          <Button size="sm" variant="ghost" onClick={onClose} disabled={isApplying}>
            Cancelar
          </Button>
          <Button
            size="sm"
            variant="accent"
            onClick={handleApplyClick}
            disabled={noneSelected || isApplying || !onApply}
            leftIcon={<Icon name="Check" size="sm" />}
          >
            {isApplying ? 'Aplicando…' : isConfirming ? `Confirmar (${acceptedList.length})` : `Aplicar (${acceptedList.length})`}
          </Button>
        </div>
      </aside>
    </div>
  );
}
