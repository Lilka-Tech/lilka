import { useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import { useAgencyChat } from '@client/lilka/features/code/hooks/useAgencyChat';
import { type CSSProperties, type KeyboardEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentAgencyPicker, type AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { deriveAvatar, deriveColor } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { AgentMsg } from '@/client/lilka/components/molecules/AgentMsg';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { trpc } from '@/client/lilka/service';
import { SpecDrivenFlow, type SpecStep } from './SpecDrivenFlow';

const asideStyle: CSSProperties = {
  width: 400,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
};

const headerStyle: CSSProperties = {
  padding: 10,
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
};

const messagesStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const composerShellStyle: CSSProperties = {
  padding: 10,
  borderTop: '1px solid var(--lk-border)',
};

const composerBoxStyle: CSSProperties = {
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 8,
};

const DEFAULT_AGENCY_STEPS: SpecStep[] = [
  { name: 'Spec', status: 'done' },
  { name: 'Plan', status: 'done' },
  { name: 'Impl', status: 'queued' },
  { name: 'Tests', status: 'queued' },
  { name: 'Review', status: 'queued' },
];

export interface CodeChatPanelProps {
  onActiveTargetChange?: (name: string | null) => void;
  onClose?: () => void;
  dock?: 'left' | 'right' | 'bottom';
}

/**
 * CodeChatPanel — right-hand 400px chat column. Reuses the v0
 * `useAgencyChat` hook (streaming, task creation, step orchestration) but
 * renders messages with the `UserMsg` / `AgentMsg` molecules. Includes
 * the Spec-Driven flow visualiser and a composer with @file chips.
 */
export function CodeChatPanel({ onActiveTargetChange, onClose, dock = 'right' }: CodeChatPanelProps) {
  const { activeFilePath, openFiles } = useEditor();
  const { messages, isStreaming, selection, setSelection, progressSteps, sendMessage, stopGeneration } = useAgencyChat();
  const [input, setInput] = useState('');

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();

  useEffect(() => {
    onActiveTargetChange?.(selection?.name ?? null);
  }, [onActiveTargetChange, selection?.name]);

  useEffect(() => {
    const handleAddToChat = (e: Event) => {
      const customEvent = e as CustomEvent<{ text: string; uri: string }>;
      const { text, uri } = customEvent.detail;
      const fileName = uri.split('/').pop() ?? 'arquivo';
      setInput((prev) => {
        const separator = prev ? '\n\n' : '';
        return prev + separator + '```' + fileName + '\n' + text + '\n```\n';
      });
    };
    window.addEventListener('lilka:ai:add-to-chat', handleAddToChat);
    return () => window.removeEventListener('lilka:ai:add-to-chat', handleAddToChat);
  }, []);

  // ── Adapter: AgentAgencyPicker uses `{ kind, id }`, useAgencyChat uses `{ type, id, name }`.
  const pickerValue = useMemo<AgentAgencyPickerValue | null>(() => {
    if (!selection) return null;
    return { kind: selection.type, id: selection.id };
  }, [selection]);

  const handlePickerChange = useCallback(
    (next: AgentAgencyPickerValue) => {
      const source = next.kind === 'agent' ? agentsQuery.data : agenciesQuery.data;
      const match = source?.find((e) => e.id === next.id);
      const name = match?.name ?? next.id;
      setSelection({ type: next.kind, id: next.id, name });
      onActiveTargetChange?.(name);
    },
    [agentsQuery.data, agenciesQuery.data, setSelection, onActiveTargetChange],
  );

  const handleSend = useCallback(() => {
    const trimmed = input.trim();
    if (!trimmed || !selection) return;
    void sendMessage(trimmed, activeFilePath);
    setInput('');
  }, [input, selection, sendMessage, activeFilePath]);

  const handleStop = useCallback(() => {
    stopGeneration();
  }, [stopGeneration]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      const isSendShortcut = e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey);
      if (isSendShortcut) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  const contextChips = useMemo(() => {
    // Prefer activeFilePath; otherwise show up to 2 most-recent open files. Static by design.
    const paths = activeFilePath
      ? [
          activeFilePath,
          ...openFiles
            .filter((f) => f.path !== activeFilePath)
            .slice(0, 1)
            .map((f) => f.path),
        ]
      : openFiles.slice(0, 2).map((f) => f.path);
    return paths.map((p) => {
      const idx = p.lastIndexOf('/');
      return { path: p, name: idx >= 0 ? p.slice(idx + 1) : p };
    });
  }, [activeFilePath, openFiles]);

  const hasSelection = !!selection;
  const isAgencySelection = selection?.type === 'agency';
  const composerPlaceholder = !hasSelection
    ? 'Escolha no seletor acima para começar.'
    : isAgencySelection
      ? 'Diga pra agência o que fazer…  ⌘↵'
      : 'Diga ao agente o que fazer…  ⌘↵';
  const flowSteps = useMemo<SpecStep[]>(() => {
    if (isAgencySelection && progressSteps.length > 0) {
      return progressSteps.map((step) => ({
        name: step.attempt && step.maxRetries && step.attempt > 1 ? `${step.name} ${step.attempt}/${step.maxRetries}` : step.name,
        status: step.status,
      }));
    }
    return DEFAULT_AGENCY_STEPS.map((step) => {
      if (step.name !== 'Impl') return step;
      return { ...step, status: isStreaming ? 'run' : 'queued' };
    });
  }, [isAgencySelection, isStreaming, progressSteps]);

  return (
    <aside
      id="code-chat-panel"
      className="lk-code-chat-panel"
      style={{
        ...asideStyle,
        width: dock === 'bottom' ? '100%' : 400,
        height: dock === 'bottom' ? 'clamp(220px, 34vh, 360px)' : undefined,
        borderLeft: dock === 'right' ? '1px solid var(--lk-border)' : 0,
        borderRight: dock === 'left' ? '1px solid var(--lk-border)' : 0,
        borderTop: dock === 'bottom' ? '1px solid var(--lk-border)' : 0,
      }}
      aria-label="Chat de assistente"
    >
      <div style={headerStyle}>
        <AgentAgencyPicker value={pickerValue} onChange={handlePickerChange} compact />
        <div style={{ flex: 1 }} />
        {onClose && (
          <button
            type="button"
            className="lk-btn lk-ghost lk-sm lk-icon"
            title="Recolher chat"
            aria-label="Recolher chat"
            aria-controls="code-chat-panel"
            aria-expanded={true}
            onClick={onClose}
          >
            <Icon name={dock === 'left' ? 'PanelLeftClose' : dock === 'bottom' ? 'PanelBottomClose' : 'PanelRightClose'} size="sm" />
          </button>
        )}
      </div>

      {isAgencySelection && <SpecDrivenFlow steps={flowSteps} />}

      <div style={messagesStyle}>
        {messages.length === 0 && !isStreaming && hasSelection && (
          <div style={{ margin: 'auto', fontSize: 12, color: 'var(--lk-fg-3)', textAlign: 'center' }}>Converse com {selection?.name}</div>
        )}

        {messages.map((msg, i) => {
          const key = `${msg.role}-${msg.timestamp?.getTime() ?? i}-${i}`;
          if (msg.role === 'user') {
            return <UserMsg key={key} text={msg.content} />;
          }

          const agentName = msg.agentName ?? selection?.name ?? 'Assistant';
          const agentId = selection?.id ?? agentName;
          return (
            <AgentMsg
              key={key}
              agentName={agentName}
              agentColor={msg.isError ? 'var(--lk-err)' : deriveColor(agentId, 'agent')}
              agentAvatar={msg.isError ? '⚠' : deriveAvatar(agentId, 'agent')}
              body={msg.content || (msg.isError ? 'Erro no stream.' : '…')}
              tools={msg.toolCalls?.map((tc) => ({
                name: tc.toolName,
                input: JSON.stringify(tc.args ?? {}),
                out: tc.result ? String(tc.result).slice(0, 120) : undefined,
              }))}
            />
          );
        })}

        {isStreaming && (
          <div
            style={{
              display: 'flex',
              gap: 6,
              padding: 8,
              background: 'var(--lk-bg-2)',
              borderRadius: 8,
              border: '1px solid var(--lk-border)',
              alignItems: 'center',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '2px 8px',
                borderRadius: 999,
                background: 'var(--lk-run-soft)',
                color: 'var(--lk-run)',
                fontSize: 11,
                fontWeight: 600,
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 999,
                  background: 'var(--lk-run)',
                  animation: 'lk-pulse 1s ease-in-out infinite',
                }}
              />
              {selection?.name ? `${selection.name} rodando` : 'Rodando'}
            </span>
            <div style={{ flex: 1 }} />
            <button
              type="button"
              onClick={handleStop}
              className="lk-btn lk-ghost lk-sm"
              aria-label="Parar geração"
              title="Parar geração"
              style={{ height: 22, color: 'var(--lk-err)' }}
            >
              <Icon name="Stop" size="sm" />
              Parar
            </button>
          </div>
        )}
      </div>

      <div style={composerShellStyle}>
        <div style={composerBoxStyle}>
          {contextChips.length > 0 && (
            <div style={{ display: 'flex', gap: 4, marginBottom: 6, flexWrap: 'wrap' }}>
              {contextChips.map((chip, idx) => (
                <span key={chip.path} className={idx === 0 ? 'lk-chip lk-accent' : 'lk-chip'} style={{ fontSize: 10, height: 18 }} title={chip.path}>
                  @{chip.name}
                </span>
              ))}
            </div>
          )}

          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={composerPlaceholder}
            disabled={!hasSelection || isStreaming}
            rows={2}
            style={{
              width: '100%',
              border: 0,
              background: 'transparent',
              outline: 'none',
              resize: 'none',
              fontSize: 12.5,
              padding: '2px 0',
              color: 'var(--lk-fg)',
              fontFamily: 'var(--lk-ff)',
              lineHeight: 1.5,
            }}
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
            <div style={{ flex: 1 }} />
            {isStreaming ? (
              <button
                type="button"
                onClick={handleStop}
                className="lk-btn lk-ghost lk-sm lk-icon"
                aria-label="Parar geração"
                title="Parar geração"
                style={{ width: 28, height: 24, color: 'var(--lk-err)' }}
              >
                <Icon name="Stop" size="sm" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSend}
                disabled={!input.trim() || !hasSelection}
                className="lk-btn lk-primary lk-sm lk-icon"
                aria-label="Enviar mensagem"
                title="Enviar mensagem (⌘↵)"
                style={{ width: 28, height: 24 }}
              >
                <Icon name="Send" size="sm" />
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
