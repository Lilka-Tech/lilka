import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { BlinkDots } from '@/client/lilka/components/molecules/BlinkDots';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { pickAgentAvatar, pickAgentColor } from '@/client/lilka/features/console/components/FlowCanvas';
import { trpc } from '@/client/lilka/service';

type ProgressKind = 'text-delta' | 'reasoning' | 'tool-call' | 'tool-result' | 'step-start' | 'step-done' | 'quality-gate-result' | 'error';

interface StreamLine {
  id: string;
  kind: ProgressKind;
  text?: string;
  toolName?: string;
}

export interface StreamDrawerProps {
  taskId: string;
  stepName: string;
  agentName: string | null;
  agentId: string | null;
  status: StatusKind;
  onClose: () => void;
}

const backdropStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  justifyContent: 'flex-end',
  zIndex: 50,
};

const drawerBaseStyle: CSSProperties = {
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
 * StreamDrawer — right-side overlay that subscribes to
 * `tasksRouter.subscribeToTaskProgress` for a single task and renders each
 * normalized event (reasoning, tool-call, tool-result, text-delta, error).
 *
 * Closes on backdrop click. Mirrors mock `StreamDrawer` (execution.jsx:116-207)
 * but uses real server events — duration / cost chips from the mock are
 * dropped until the server starts emitting them on step-done.
 */
export function StreamDrawer({ taskId, stepName, agentName, agentId, status, onClose }: StreamDrawerProps) {
  const [lines, setLines] = useState<StreamLine[]>([]);

  // Subscribe to progress events. Each event is a normalized chunk (see
  // `TaskProgressResponse`) — we just accumulate them by append-only.
  trpc.tasksRouter.subscribeToTaskProgress.useSubscription(
    { taskId },
    {
      onData: (raw: unknown) => {
        // The generated tRPC client types subscription payloads as `unknown`
        // (the server file doesn't declare a concrete output schema on the
        // subscription), so normalise here. Shape is `TaskProgressResponse`.
        const event = (raw ?? {}) as {
          type: ProgressKind;
          text?: string;
          toolName?: string;
        };
        const text = typeof event.text === 'string' ? event.text : undefined;
        setLines((prev) => [
          ...prev,
          {
            id: `${event.type}:${prev.length}`,
            kind: event.type,
            text,
            toolName: event.toolName,
          },
        ]);
      },
    },
  );

  // Ensure Escape closes the drawer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const color = pickAgentColor(agentId);
  const avatar = pickAgentAvatar(agentName ?? stepName);
  const isEmpty = lines.length === 0 && status !== 'running';
  const drawerStyle: CSSProperties = {
    ...drawerBaseStyle,
    width: isEmpty ? 360 : 520,
    maxWidth: '95vw',
  };

  return (
    <div style={backdropStyle}>
      <button type="button" aria-label="Fechar painel de stream" onClick={onClose} style={backdropButtonStyle} />
      <div style={drawerStyle} role="dialog" aria-modal="true" aria-label="Stream da execução">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: 6,
              background: color,
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              fontSize: 15,
              fontFamily: 'var(--lk-ff-mono)',
            }}
          >
            {avatar}
          </div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{agentName ? `${agentName} · ${stepName}` : stepName}</div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>task · {taskId.slice(0, 8)}</div>
          </div>
          <div style={{ flex: 1 }} />
          <StatusChip status={status} />
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label="Fechar" />
        </div>

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '14px 16px',
            fontFamily: 'var(--lk-ff-mono)',
            fontSize: 12,
            lineHeight: 1.6,
          }}
        >
          {isEmpty && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
                padding: '24px 8px',
                color: 'var(--lk-fg-3)',
                fontFamily: 'var(--lk-ff)',
                textAlign: 'center',
              }}
            >
              <Icon name="Eye" size="md" style={{ color: 'var(--lk-fg-4)' }} />
              <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--lk-fg-2)' }}>Sem eventos de stream</div>
              <div style={{ fontSize: 11 }}>Esta execução não registrou progresso para exibir aqui.</div>
            </div>
          )}
          {lines.map((line) => (
            <StreamLineItem key={line.id} line={line} />
          ))}
          {status === 'running' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--lk-fg-3)' }}>
              <span className="lk-dot lk-run" />
              <span style={{ fontSize: 11 }}>
                streaming
                <BlinkDots />
              </span>
            </div>
          )}
        </div>

        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', gap: 6 }}>
          <Button size="sm" leftIcon={<Icon name="Refresh" size="sm" />}>
            Re-rodar
          </Button>
          <Button
            size="sm"
            leftIcon={<Icon name="Copy" size="sm" />}
            disabled={lines.length === 0}
            onClick={() => {
              const text = lines
                .map((l) => l.text ?? '')
                .filter(Boolean)
                .join('\n');
              if (text && typeof navigator !== 'undefined' && navigator.clipboard) {
                navigator.clipboard.writeText(text).catch(() => {});
              }
            }}
          >
            Copiar output
          </Button>
        </div>
      </div>
    </div>
  );
}

function StreamLineItem({ line }: { line: StreamLine }) {
  if (line.kind === 'reasoning') {
    return (
      <div style={{ marginBottom: 10 }}>
        <div style={{ color: 'var(--lk-fg-4)', fontSize: 10, marginBottom: 2, textTransform: 'uppercase', letterSpacing: 0.6 }}>thinking</div>
        <div style={{ color: 'var(--lk-fg-3)', fontStyle: 'italic' }}>{line.text ?? '…'}</div>
      </div>
    );
  }
  if (line.kind === 'tool-call') {
    return (
      <div style={{ marginBottom: 10, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <Icon name="Tool" size="sm" style={{ color: 'var(--lk-info)', marginTop: 2 }} />
        <div style={{ flex: 1 }}>
          <div style={{ color: 'var(--lk-info)', fontSize: 10, marginBottom: 2, textTransform: 'uppercase', letterSpacing: 0.6 }}>tool call</div>
          <div style={{ color: 'var(--lk-fg)', background: 'var(--lk-info-soft)', padding: '4px 8px', borderRadius: 4 }}>{line.toolName ?? 'tool'}</div>
        </div>
      </div>
    );
  }
  if (line.kind === 'tool-result') {
    return <div style={{ marginBottom: 10, marginLeft: 22, color: 'var(--lk-fg-2)', fontSize: 11.5 }}>{line.text ?? ''}</div>;
  }
  if (line.kind === 'text-delta') {
    return <div style={{ marginBottom: 6, color: 'var(--lk-fg)', whiteSpace: 'pre-wrap' }}>{line.text ?? ''}</div>;
  }
  if (line.kind === 'step-start') {
    return (
      <div style={{ marginBottom: 6, color: 'var(--lk-fg-3)', fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6 }}>
        step start {line.text ?? ''}
      </div>
    );
  }
  if (line.kind === 'step-done') {
    return <div style={{ marginBottom: 6, color: 'var(--lk-ok)', fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6 }}>step done</div>;
  }
  if (line.kind === 'error') {
    return <div style={{ marginBottom: 10, color: 'var(--lk-err)', background: 'var(--lk-err-soft)', padding: 8, borderRadius: 6 }}>{line.text ?? 'erro'}</div>;
  }
  return <div style={{ color: 'var(--lk-fg-3)', fontSize: 11 }}>{line.kind}</div>;
}
