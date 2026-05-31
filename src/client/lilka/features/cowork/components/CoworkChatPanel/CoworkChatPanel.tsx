import {
  type CSSProperties,
  type KeyboardEvent,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { type PickerKind } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { buildEntry } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { AgentMsg, type AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg';
import { BlinkDots } from '@/client/lilka/components/molecules/BlinkDots';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { PromptAssistPanel, type PromptFileCandidate, usePromptAssist } from '@/client/lilka/components/molecules/PromptAssist';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { WorkLauncherMenu } from '@/client/lilka/components/molecules/WorkLauncherMenu';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { AgencyTaskWorkspace } from '@/client/lilka/features/task-workflow/components/AgencyTaskWorkspace';
import { getFileContextDropResult, useAttachments } from '@/client/lilka/hooks/useAttachments';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';

export interface CoworkChatPanelProps {
  fileCandidates?: PromptFileCandidate[];
  onClose: () => void;
  onActionSettled?: () => void;
}

type CoworkTarget = {
  kind: PickerKind;
  id: string;
};

type CoworkPickerItem = {
  id: string;
  name: string;
  emoji?: string | null;
};

const COWORK_CONVERSATION_TITLE = 'Organizar pasta';
const LEGACY_COWORK_CONVERSATION_TITLES = ['Organizar Downloads'];
const COWORK_CHAT_MIN_WIDTH = 320;
const COWORK_CHAT_MAX_WIDTH = 640;

function responseText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

const asideStyle: CSSProperties = {
  width: 380,
  flexShrink: 0,
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  position: 'relative',
};

const headerStyle: CSSProperties = {
  minHeight: 52,
  padding: '8px 10px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  boxSizing: 'border-box',
};

const messagesScroller: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

const composerWrap: CSSProperties = {
  padding: 12,
  borderTop: '1px solid var(--lk-border)',
};

const composerRow: CSSProperties = {
  display: 'flex',
  gap: 6,
  alignItems: 'center',
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 6,
};

function titleFromPrompt(text: string): string {
  const firstLine = text
    .trim()
    .split('\n')
    .find((line) => line.trim().length > 0)
    ?.trim();
  if (!firstLine) return COWORK_CONVERSATION_TITLE;
  return firstLine.length > 64 ? `${firstLine.slice(0, 61)}...` : firstLine;
}

/**
 * CoworkChatPanel — 380px right-rail chat bound to Cowork conversations for
 * selected agents. Agency selections create tasks instead of sending messages.
 * Workflow:
 *
 *  1. On mount, pick the first available agent.
 *  2. Locate (don't create) an existing `kind + targetId` conversation in
 *     `useConversations`.
 *     Conversation is created lazily on the first `send()` so we don't spam
 *     empty threads on every page load.
 *  3. Render messages via the persisted-history aggregator in
 *     `useConversationStream`.
 *
 */
export function CoworkChatPanel({ fileCandidates = [], onClose, onActionSettled }: CoworkChatPanelProps) {
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const { conversations, create } = useConversations({ surface: 'cowork' });
  const { panelSizes, setPanelSize } = useWorkspaceChrome();
  const { attachments, attachmentFeedback, addAttachments, removeAttachment, clearAttachments, serializeAttachments } = useAttachments();
  const inputRef = useRef<HTMLInputElement>(null);
  const resizeStartRef = useRef<{ x: number; width: number } | null>(null);
  const [resizing, setResizing] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [isDraftOpen, setIsDraftOpen] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();

  // 1. Default agent: first available agent, else null.
  const defaultAgent = useMemo(() => {
    const agents = (agentsQuery.data ?? []) as unknown as CoworkPickerItem[];
    return agents[0] ?? null;
  }, [agentsQuery.data]);

  const [pickerValue, setPickerValue] = useState<CoworkTarget | null>(null);

  // Seed the picker with the default agent once it arrives.
  useEffect(() => {
    if (!pickerValue && defaultAgent) {
      setPickerValue({ kind: 'agent', id: responseText(defaultAgent.id) });
    }
  }, [defaultAgent, pickerValue]);

  const effectiveTargetId = pickerValue?.id ?? null;
  const effectiveKind = pickerValue?.kind ?? null;
  const selectedTarget = useMemo(() => {
    if (!pickerValue) return null;
    const source = (pickerValue.kind === 'agent' ? agentsQuery.data : agenciesQuery.data) as unknown as CoworkPickerItem[] | undefined;
    return source?.find((item) => item.id === pickerValue.id) ?? null;
  }, [agenciesQuery.data, agentsQuery.data, pickerValue]);

  // 2. Locate existing conversation (don't create on mount).
  const targetConversations = useMemo(() => {
    if (!effectiveTargetId || !effectiveKind) return null;
    return conversations.filter((c) => c.kind === effectiveKind && c.targetId === effectiveTargetId);
  }, [conversations, effectiveKind, effectiveTargetId]);

  const conversation = useMemo(() => {
    if (isDraftOpen || !targetConversations) return null;
    if (activeConversationId) return targetConversations.find((c) => c.id === activeConversationId) ?? null;
    return (
      targetConversations.find((c) => c.title === COWORK_CONVERSATION_TITLE || LEGACY_COWORK_CONVERSATION_TITLES.includes(c.title)) ??
      targetConversations[0] ??
      null
    );
  }, [activeConversationId, isDraftOpen, targetConversations]);

  const [composerText, setComposerText] = useState('');
  const [pendingSend, setPendingSend] = useState<PendingSend | null>(null);
  const [assistIndex, setAssistIndex] = useState(0);
  const assist = usePromptAssist({ value: composerText, fileCandidates });
  const assistOpen = assist.isOpen && assistIndex < assist.options.length;
  const panelWidth = Math.min(COWORK_CHAT_MAX_WIDTH, Math.max(COWORK_CHAT_MIN_WIDTH, Math.round(panelSizes.coworkChatSide ?? 380)));

  const handleSend = async () => {
    const raw = composerText.trim();
    const prompt = serializeAttachments(raw).trim();
    if (!prompt || !effectiveTargetId || !effectiveKind) return;
    if (effectiveKind !== 'agent') return;

    // Lazy-create conversation on first send.
    let convoId = conversation?.id;
    if (!convoId) {
      const next = await create.mutateAsync({
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.COWORK,
        targetId: effectiveTargetId,
        title: titleFromPrompt(raw),
      });
      convoId = next.id;
    }
    if (!convoId) return;
    setActiveConversationId(convoId);
    setIsDraftOpen(false);
    setComposerText('');
    clearAttachments();
    setPendingSend({ conversationId: convoId, prompt, nonce: Date.now() });
  };

  const startChat = useCallback(
    (agent: AgentResponse) => {
      setPickerValue({ kind: 'agent', id: responseText(agent.id) });
      setActiveConversationId(null);
      setIsDraftOpen(true);
      setPendingSend(null);
      setComposerText('');
      clearAttachments();
      window.requestAnimationFrame(() => inputRef.current?.focus());
    },
    [clearAttachments],
  );

  const startTask = useCallback(
    (agency: AgencyResponse) => {
      setPickerValue({ kind: 'agency', id: responseText(agency.id) });
      setActiveConversationId(null);
      setPendingSend(null);
      setComposerText('');
      clearAttachments();
    },
    [clearAttachments],
  );

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => {
      const start = resizeStartRef.current;
      if (!start) return;
      setPanelSize('coworkChatSide', Math.min(COWORK_CHAT_MAX_WIDTH, Math.max(COWORK_CHAT_MIN_WIDTH, Math.round(start.width + start.x - event.clientX))));
    };
    const onUp = () => {
      resizeStartRef.current = null;
      setResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp, { once: true });
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [resizing, setPanelSize]);

  const startResize = useCallback(
    (event: ReactPointerEvent<HTMLHRElement>) => {
      event.preventDefault();
      resizeStartRef.current = { x: event.clientX, width: panelWidth };
      setResizing(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [panelWidth],
  );

  const handleDrop = useCallback(
    (event: ReactDragEvent<HTMLElement>) => {
      event.preventDefault();
      setDragActive(false);
      addAttachments(getFileContextDropResult(event.dataTransfer));
    },
    [addAttachments],
  );

  const handleDragOver = useCallback((event: ReactDragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragActive(true);
  }, []);

  const handleDragLeave = useCallback((event: ReactDragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragActive(false);
  }, []);

  const selectAssistOption = (option: (typeof assist.options)[number]) => {
    setComposerText(assist.apply(option));
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (assistOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAssistIndex((value) => (value + 1) % assist.options.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAssistIndex((value) => (value - 1 + assist.options.length) % assist.options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const selected = assist.options[Math.min(assistIndex, assist.options.length - 1)];
        if (selected) selectAssistOption(selected);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAssistIndex(assist.options.length);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const isAgencyTarget = effectiveKind === 'agency';
  const composerDisabled = !effectiveTargetId || agentsQuery.isLoading;

  return (
    <aside
      className="lk-cowork-chat-panel"
      style={{
        ...asideStyle,
        width: panelWidth,
        outline: dragActive ? '2px solid var(--lk-accent)' : undefined,
        outlineOffset: dragActive ? -2 : undefined,
      }}
      aria-label="Chat Cowork"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      <hr
        tabIndex={0}
        aria-label="Redimensionar chat"
        aria-orientation="vertical"
        title="Arraste para redimensionar"
        onPointerDown={startResize}
        style={{
          position: 'absolute',
          top: 0,
          left: -4,
          bottom: 0,
          width: 8,
          margin: 0,
          padding: 0,
          border: 0,
          background: resizing ? 'var(--lk-accent)' : 'color-mix(in srgb, var(--lk-border-strong) 55%, transparent)',
          cursor: 'col-resize',
          zIndex: 3,
        }}
      />
      <div style={headerStyle}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <TargetSummary kind={effectiveKind} name={selectedTarget?.name ?? null} emoji={selectedTarget?.emoji ?? null} />
        </div>
        <WorkLauncherMenu onStartChat={startChat} onStartTask={startTask} />
        <Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Ocultar chat lateral" title="Ocultar chat">
          <Icon name="PanelRightClose" size="sm" />
        </Button>
      </div>

      {isAgencyTarget && effectiveTargetId ? (
        <AgencyTaskWorkspace agencyId={effectiveTargetId} />
      ) : conversation ? (
        <ActiveStream
          key={conversation.id}
          conversationId={conversation.id}
          targetKind={conversation.kind as PickerKind}
          targetId={conversation.targetId as string}
          targetName={selectedTarget?.name ?? conversation.targetName ?? 'Assistente'}
          pendingSend={pendingSend}
          onPendingSendConsumed={() => setPendingSend(null)}
          onSettled={onActionSettled}
        />
      ) : (
        <EmptyStream />
      )}

      {!isAgencyTarget && (
        <div style={{ ...composerWrap, position: 'relative' }}>
          {assistOpen && <PromptAssistPanel options={assist.options} activeIndex={assistIndex} onSelect={selectAssistOption} />}
          {attachments.length > 0 && (
            <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
              {attachments.map((attachment) => (
                <FileAttachmentChip
                  key={attachment.id}
                  name={attachment.name}
                  extension={attachment.extension}
                  onRemove={() => removeAttachment(attachment.id)}
                />
              ))}
            </div>
          )}
          {attachmentFeedback && (
            <div style={{ color: 'var(--lk-warn)', fontSize: 12, marginBottom: 8 }} role="status">
              {attachmentFeedback}
            </div>
          )}
          <div style={composerRow}>
            <input
              ref={inputRef}
              value={composerText}
              onChange={(e) => {
                setComposerText(e.target.value);
                setAssistIndex(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Pergunte ou arraste um arquivo..."
              disabled={composerDisabled}
              style={{
                flex: 1,
                border: 0,
                background: 'transparent',
                outline: 'none',
                fontSize: 12.5,
                padding: '4px 2px',
                color: 'var(--lk-fg)',
              }}
              aria-label="Mensagem"
            />
            <Button
              variant="primary"
              size="sm"
              iconOnly
              onClick={() => void handleSend()}
              disabled={composerDisabled || (composerText.trim().length === 0 && attachments.length === 0)}
              aria-label="Enviar"
            >
              <Icon name="Send" size="sm" />
            </Button>
          </div>
        </div>
      )}
    </aside>
  );
}

interface ActiveStreamProps {
  conversationId: string;
  targetKind: PickerKind;
  targetId: string;
  targetName: string;
  pendingSend: PendingSend | null;
  onPendingSendConsumed: () => void;
  onSettled?: () => void;
}

interface PendingSend {
  conversationId: string;
  prompt: string;
  nonce: number;
}

/**
 * ActiveStream — owns the `useConversationStream` subscription for one
 * conversation and drains pending sends from the parent. Rendered with a
 * `key={conversationId}` so switching targets remounts cleanly.
 */
function ActiveStream({ conversationId, targetKind, targetId, targetName, pendingSend, onPendingSendConsumed, onSettled }: ActiveStreamProps) {
  const consumedNonceRef = useRef<number | null>(null);
  const taskId = useMemo(() => {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
    return `task-${conversationId}-${Date.now()}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  const { messages, streaming, send, error } = useConversationStream({ conversationId, agentId: targetId, taskId });

  const assistantEntry = useMemo(() => buildEntry({ id: targetId, name: targetName, role: '', kind: targetKind }), [targetId, targetKind, targetName]);

  // Drain pending sends queued by the parent. This also covers an existing
  // conversation, where refs would not retrigger the child effect.
  useEffect(() => {
    if (pendingSend?.conversationId === conversationId && consumedNonceRef.current !== pendingSend.nonce) {
      consumedNonceRef.current = pendingSend.nonce;
      const prompt = pendingSend.prompt;
      onPendingSendConsumed();
      void send(prompt).finally(onSettled);
    }
  }, [conversationId, pendingSend, send, onPendingSendConsumed, onSettled]);

  return (
    <div style={messagesScroller}>
      {messages.length === 0 && !streaming && (
        <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>Pergunte algo sobre os arquivos abertos.</div>
      )}

      {messages.map((msg, i) => {
        if (msg.role === 'user') {
          // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only
          return <UserMsg key={`u-${i}`} text={msg.content} />;
        }
        if (msg.role === 'assistant') {
          const tools: AgentMsgToolCall[] = (msg.toolCalls ?? []).map((t) => ({ name: t.name, input: t.input, out: t.output }));
          return (
            <AgentMsg
              // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only
              key={`a-${i}`}
              agentName={assistantEntry.name}
              agentColor={assistantEntry.color}
              agentAvatar={assistantEntry.avatar}
              body={msg.content}
              tools={tools}
              handoff={msg.handoff}
              tokens={msg.tokens}
              duration={msg.durationMs ? `${(msg.durationMs / 1000).toFixed(1)}s` : undefined}
              compact
            />
          );
        }
        return null;
      })}

      {streaming && (
        <div>
          <AgentMsg
            agentName={assistantEntry.name}
            agentColor={assistantEntry.color}
            agentAvatar={assistantEntry.avatar}
            body={streaming.text || '…'}
            tools={streaming.toolCalls}
            compact
          />
          <div style={{ marginLeft: 38, marginTop: 4, fontSize: 11, color: 'var(--lk-fg-3)' }}>
            <BlinkDots />
          </div>
        </div>
      )}

      {error && (
        <div role="alert" style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
          {error.message}
        </div>
      )}
    </div>
  );
}

function EmptyStream() {
  return (
    <div style={{ ...messagesScroller, minHeight: 0, justifyContent: 'center', textAlign: 'center' }}>
      <div style={{ color: 'var(--lk-fg)', fontSize: 13, fontWeight: 600 }}>Chat de organização</div>
      <div style={{ color: 'var(--lk-fg-3)', fontSize: 12.5, lineHeight: 1.5 }}>
        Arraste arquivos para adicionar contexto ou peça uma ação para a pasta aberta.
      </div>
    </div>
  );
}

function TargetSummary({ kind, name, emoji }: { kind: PickerKind | null; name: string | null; emoji?: string | null }) {
  if (!kind || !name) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
        <Icon name="Chat" size="sm" />
        <span>Sem alvo selecionado</span>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
      <EntityIdentityBadge kind={kind} name={name} emoji={emoji} size="sm" />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
        <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{kind === 'agency' ? 'Task workflow' : 'Chat com agente'}</div>
      </div>
    </div>
  );
}
