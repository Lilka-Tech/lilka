import { useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import { useAgencyChat } from '@client/lilka/features/code/hooks/useAgencyChat';
import { type CSSProperties, type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentAgencyPicker, type AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { deriveAvatar, deriveColor } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { AgentMsg } from '@/client/lilka/components/molecules/AgentMsg';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { trpc } from '@/client/lilka/service';
import { SpecDrivenFlow, type SpecStep } from './SpecDrivenFlow';

export const FOCUS_CHAT_EVENT = 'lilka:code:focusChat';

const asideStyle: CSSProperties = {
  width: 400,
  flexShrink: 0,
  background: 'var(--lk-panel)',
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

const DEFAULT_STEPS: SpecStep[] = [
  { name: 'Spec', status: 'done' },
  { name: 'Plan', status: 'done' },
  { name: 'Impl', status: 'run' },
  { name: 'Tests', status: 'queued' },
  { name: 'Review', status: 'queued' },
];

type ComposerMode = 'edit' | 'agent' | 'ask';

export interface CodeChatPanelProps {
  /** Lifted up so the StatusBar can show the currently active agency. */
  onActiveAgencyChange?: (name: string | null) => void;
}

/**
 * CodeChatPanel — right-hand 400px chat column. Reuses the v0
 * `useAgencyChat` hook (streaming, task creation, step orchestration) but
 * renders messages with the `UserMsg` / `AgentMsg` molecules. Includes
 * the Spec-Driven flow visualiser and a composer with @file chips.
 */
export function CodeChatPanel({ onActiveAgencyChange }: CodeChatPanelProps) {
  const { activeFilePath, openFiles } = useEditor();
  const { messages, isStreaming, selection, setSelection, sendMessage, clearMessages } = useAgencyChat();
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<ComposerMode>('agent');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const handler = () => textareaRef.current?.focus();
    window.addEventListener(FOCUS_CHAT_EVENT, handler);
    return () => window.removeEventListener(FOCUS_CHAT_EVENT, handler);
  }, []);

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();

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
      if (next.kind === 'agency') onActiveAgencyChange?.(name);
      else onActiveAgencyChange?.(null);
    },
    [agentsQuery.data, agenciesQuery.data, setSelection, onActiveAgencyChange],
  );

  const handleSend = useCallback(() => {
    const trimmed = input.trim();
    if (!trimmed || !selection) return;
    void sendMessage(trimmed, activeFilePath);
    setInput('');
  }, [input, selection, sendMessage, activeFilePath]);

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

  return (
    <aside style={asideStyle} aria-label="Agency chat">
      <div style={headerStyle}>
        <AgentAgencyPicker value={pickerValue} onChange={handlePickerChange} compact />
        <div style={{ flex: 1 }} />
        <button type="button" className="lk-btn lk-ghost lk-sm lk-icon" title="Clear" aria-label="Clear conversation" onClick={clearMessages}>
          <Icon name="Refresh" size="sm" />
        </button>
      </div>

      <SpecDrivenFlow steps={DEFAULT_STEPS} />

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
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={hasSelection ? 'Diga pra agência o que fazer…  ⌘↵' : 'Escolha no seletor acima para começar.'}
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
            {(['edit', 'agent', 'ask'] as const).map((m) => {
              const active = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className="lk-btn lk-ghost lk-sm"
                  style={{
                    fontSize: 10.5,
                    height: 22,
                    color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                    background: active ? 'var(--lk-accent-soft)' : 'transparent',
                  }}
                >
                  {m}
                </button>
              );
            })}
            <div style={{ flex: 1 }} />
            <button
              type="button"
              onClick={handleSend}
              disabled={!input.trim() || !hasSelection || isStreaming}
              className="lk-btn lk-primary lk-sm lk-icon"
              aria-label="Send"
              title="Send (⌘↵)"
              style={{ width: 28, height: 24 }}
            >
              <Icon name="Send" size="sm" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
