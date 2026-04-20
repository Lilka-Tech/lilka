import { type CSSProperties, type KeyboardEvent, type MutableRefObject, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentAgencyPicker, type AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { buildEntry } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { AgentMsg, type AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg';
import { BlinkDots } from '@/client/lilka/components/molecules/BlinkDots';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { trpc } from '@/client/lilka/service';

export interface CoworkChatPanelProps {
  /** Absolute path of the file currently selected in the grid (context chip). */
  selectedFilePath: string | null;
  /** Human-readable filename derived from `selectedFilePath` for the context chip. */
  selectedFileName: string | null;
  onClose: () => void;
}

const COWORK_CONVERSATION_TITLE = 'Organizar Downloads';

const asideStyle: CSSProperties = {
  width: 380,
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

/**
 * CoworkChatPanel — 380px right-rail chat bound to a single "Organizar
 * Downloads" conversation. Workflow:
 *
 *  1. On mount, pick a default agent: the one named `Scout`
 *     (case-insensitive), falling back to `agents[0]`.
 *  2. Locate (don't create) an existing `kind:agent + title:Organizar
 *     Downloads + targetId:scoutId` conversation in `useConversations`.
 *     Conversation is created lazily on the first `send()` so we don't spam
 *     empty threads on every page load.
 *  3. Render messages via the persisted-history aggregator in
 *     `useConversationStream`.
 *
 * The selected file is passed into the prompt as a `Contexto:` preamble —
 * the backend doesn't have a real attachment channel yet, so surfacing the
 * context via text is the defensible minimum.
 */
export function CoworkChatPanel({ selectedFilePath, selectedFileName, onClose }: CoworkChatPanelProps) {
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const { conversations, create } = useConversations();

  // 1. Default agent: prefer "Scout", else first agent, else null.
  const defaultAgentId = useMemo(() => {
    const agents = agentsQuery.data ?? [];
    const scout = agents.find((a) => a.name.toLowerCase().includes('scout'));
    return scout?.id ?? agents[0]?.id ?? null;
  }, [agentsQuery.data]);

  const [pickerValue, setPickerValue] = useState<AgentAgencyPickerValue | null>(null);

  // Seed the picker with the default agent once it arrives.
  useEffect(() => {
    if (!pickerValue && defaultAgentId) {
      setPickerValue({ kind: 'agent', id: defaultAgentId });
    }
  }, [defaultAgentId, pickerValue]);

  const effectiveTargetId = pickerValue?.id ?? null;

  // 2. Locate existing conversation (don't create on mount).
  const conversation = useMemo(() => {
    if (!effectiveTargetId) return null;
    return conversations.find((c) => c.kind === 'agent' && c.targetId === effectiveTargetId && c.title === COWORK_CONVERSATION_TITLE) ?? null;
  }, [conversations, effectiveTargetId]);

  const [composerText, setComposerText] = useState('');

  const handleSend = async () => {
    const raw = composerText.trim();
    if (!raw || !effectiveTargetId) return;

    // Prepend the selected-file context; keeps the LLM aware without
    // requiring a real attachment channel.
    const decorated = selectedFileName ? `Contexto: arquivo selecionado "${selectedFilePath ?? selectedFileName}"\n\n${raw}` : raw;

    // Lazy-create conversation on first send.
    let convoId = conversation?.id;
    if (!convoId) {
      const next = await create.mutateAsync({
        kind: 'agent',
        targetId: effectiveTargetId,
        title: COWORK_CONVERSATION_TITLE,
      });
      convoId = next.id;
    }
    setComposerText('');
    // Queue the prompt on the bridge refs: `useConversations().create`
    // invalidates the conversations query on success, which causes the
    // parent to re-find the new conversation and mount `<ActiveStream>`
    // with its id. The child's drain effect reads these refs exactly once.
    pendingPromptRef.current = decorated;
    pendingConvoIdRef.current = convoId;
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  // ---- Lazy-send bridge -----------------------------------------------
  // `useConversationStream` needs a non-null conversationId. When the user
  // sends their first message and we have to *create* a conversation, the
  // stream hook can't open until the new id has landed in `conversations`
  // and been selected above. The refs below ferry the pending prompt across
  // that render boundary; the `ActiveStream` child picks it up in an effect.
  const pendingPromptRef = useRef<string | null>(null);
  const pendingConvoIdRef = useRef<string | null>(null);

  const composerDisabled = !effectiveTargetId || agentsQuery.isLoading;

  if (!agentsQuery.isLoading && (agentsQuery.data ?? []).length === 0) {
    return (
      <aside style={asideStyle} aria-label="Chat Cowork">
        <div style={headerStyle}>
          <div style={{ flex: 1, fontSize: 13, fontWeight: 600, color: 'var(--lk-fg-2)' }}>Chat</div>
          <Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Fechar chat">
            <Icon name="X" size="sm" />
          </Button>
        </div>
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
          Nenhum agente disponível. Cadastre um agente para conversar sobre a sua pasta.
        </div>
      </aside>
    );
  }

  return (
    <aside style={asideStyle} aria-label="Chat Cowork">
      <div style={headerStyle}>
        <AgentAgencyPicker value={pickerValue} onChange={setPickerValue} compact />
        <div style={{ flex: 1 }} />
        <Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Fechar chat">
          <Icon name="X" size="sm" />
        </Button>
      </div>

      {conversation ? (
        <ActiveStream
          key={conversation.id}
          conversationId={conversation.id}
          agentId={conversation.targetId}
          targetName={conversation.targetName ?? 'Assistente'}
          pendingPromptRef={pendingPromptRef}
          pendingConvoIdRef={pendingConvoIdRef}
        />
      ) : (
        <EmptyStream />
      )}

      <div style={composerWrap}>
        <div style={composerRow}>
          <Button variant="ghost" size="sm" iconOnly disabled={composerDisabled} aria-label="Mais opções">
            <Icon name="Plus" size="sm" />
          </Button>
          <input
            value={composerText}
            onChange={(e) => setComposerText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Pergunte ou arraste um arquivo…"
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
            disabled={composerDisabled || composerText.trim().length === 0}
            aria-label="Enviar"
          >
            <Icon name="Send" size="sm" />
          </Button>
        </div>
        {selectedFileName && (
          <div
            style={{
              fontSize: 10.5,
              color: 'var(--lk-fg-3)',
              marginTop: 6,
              display: 'flex',
              gap: 4,
              flexWrap: 'wrap',
              alignItems: 'center',
            }}
          >
            <Chip style={{ fontSize: 10 }} leftIcon={<Icon name="File" size="sm" />}>
              {selectedFileName}
            </Chip>
            <span style={{ color: 'var(--lk-fg-4)' }}>no contexto</span>
          </div>
        )}
      </div>
    </aside>
  );
}

interface ActiveStreamProps {
  conversationId: string;
  agentId: string;
  targetName: string;
  pendingPromptRef: MutableRefObject<string | null>;
  pendingConvoIdRef: MutableRefObject<string | null>;
}

/**
 * ActiveStream — owns the `useConversationStream` subscription for one
 * conversation and drains the pending-prompt ref when the parent creates a
 * fresh thread. Rendered with a `key={conversationId}` so switching targets
 * remounts cleanly.
 */
function ActiveStream({ conversationId, agentId, targetName, pendingPromptRef, pendingConvoIdRef }: ActiveStreamProps) {
  const taskId = useMemo(() => {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
    return `task-${conversationId}-${Date.now()}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  const { messages, streaming, send, error } = useConversationStream({ conversationId, agentId, taskId });

  const assistantEntry = useMemo(() => buildEntry({ id: agentId, name: targetName, role: '', kind: 'agent' }), [agentId, targetName]);

  // Drain any pending prompt the parent queued (see lazy-send bridge above).
  useEffect(() => {
    if (pendingConvoIdRef.current === conversationId && pendingPromptRef.current) {
      const prompt = pendingPromptRef.current;
      pendingPromptRef.current = null;
      pendingConvoIdRef.current = null;
      void send(prompt);
    }
  }, [conversationId, send, pendingPromptRef, pendingConvoIdRef]);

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
              cost={msg.cost}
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
    <div style={{ ...messagesScroller, alignItems: 'center', justifyContent: 'center', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
      <div style={{ textAlign: 'center', maxWidth: 240 }}>Envie uma mensagem para iniciar uma conversa sobre esta pasta.</div>
    </div>
  );
}
