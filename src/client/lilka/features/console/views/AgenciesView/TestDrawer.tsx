import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';

export interface TestDrawerProps {
  agencyId: string;
  agencyName: string;
  /** Called with the created taskId so the parent can pivot to Execução. */
  onCreated?: (taskId: string) => void;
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
  width: 480,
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
 * TestDrawer — form for running a test execution of the agency. Posts to
 * `tasksRouter.createTask` with `type: 'agency'` + typed input. Shown via the
 * `Testar` and `Nova execução` toolbar buttons in AgenciesView.
 */
export function TestDrawer({ agencyId, agencyName, onCreated, onClose }: TestDrawerProps) {
  const utils = trpc.useUtils();
  const [input, setInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const createTask = trpc.tasksRouter.createTask.useMutation({
    onSuccess: (task) => {
      utils.tasksRouter.queryTasksByAgency.invalidate({ agencyId });
      if (task?.id && onCreated) onCreated(task.id);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(err.message ?? 'Erro ao criar execução.');
    },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !createTask.isPending) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, createTask.isPending]);

  const handleRun = () => {
    setErrorMessage(null);
    const trimmed = input.trim();
    createTask.mutate({
      type: 'agency',
      agencyId,
      input: trimmed || undefined,
    });
  };

  return (
    <div style={backdropStyle}>
      <button
        type="button"
        aria-label="Fechar painel de teste"
        onClick={() => !createTask.isPending && onClose()}
        disabled={createTask.isPending}
        style={backdropButtonStyle}
      />
      <div style={panelStyle} role="dialog" aria-modal="true" aria-label="Nova execução">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <Icon name="PlayO" size="sm" />
          <div>
            <div style={{ fontWeight: 600, fontSize: 13 }}>Nova execução</div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{agencyName}</div>
          </div>
          <div style={{ flex: 1 }} />
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            leftIcon={<Icon name="X" size="sm" />}
            onClick={onClose}
            aria-label="Fechar"
            disabled={createTask.isPending}
          />
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Input inicial</span>
            <textarea
              rows={8}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Opcional. Texto que será passado ao primeiro step."
              style={{ ...inputStyle, padding: '10px 12px', height: 'auto', resize: 'vertical', fontFamily: 'var(--lk-ff-mono)', fontSize: 12 }}
            />
          </label>

          {errorMessage && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{errorMessage}</div>}
        </div>

        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button size="sm" onClick={onClose} disabled={createTask.isPending}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Bolt" size="sm" />} onClick={handleRun} disabled={createTask.isPending}>
            {createTask.isPending ? 'Criando…' : 'Rodar'}
          </Button>
        </div>
      </div>
    </div>
  );
}
