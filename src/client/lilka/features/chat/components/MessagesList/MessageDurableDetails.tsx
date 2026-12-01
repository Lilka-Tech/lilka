import { type ReactNode, useMemo, useState } from 'react';
import { AgentMsg } from '@/client/lilka/components/molecules/AgentMsg';
import { messageContentToText } from '@/client/lilka/components/molecules/MessageContent';
import { useResidentPayloadLease } from '@/client/lilka/hooks/useResidentPayloadLease';
import { t } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { UUID } from '@/server/shared/types/uuid';
import { collectPresentationSecrets, redactPresentationText, redactPresentationValue } from '@/shared/helpers/presentation-redaction.helper';

type Field = 'content' | 'input' | 'output' | 'streamParts' | 'providerMetadata';
type OwnerKind = 'conversation' | 'task' | 'task-row';
function ContentPage({ conversationId, messageId, kind }: { conversationId: UUID; messageId: UUID; kind: OwnerKind }) {
  const admitted = useResidentPayloadLease(kind === 'conversation' ? conversationId : `task:${conversationId}`, 64 * 1024);
  const [field, setField] = useState<Field>(kind === 'task-row' ? 'input' : 'content');
  const [offsets, setOffsets] = useState([0]);
  const offset = offsets.at(-1) ?? 0;
  const conversationQuery = trpc.messageRouter.queryConversationMessageContentRange.useQuery(
    { conversationId, messageId, field, offset, limitBytes: 16384 },
    { enabled: admitted && kind === 'conversation', gcTime: 0, staleTime: Infinity },
  );
  const taskQuery = trpc.messageRouter.queryTaskMessageContentRange.useQuery(
    { taskId: conversationId, messageId, field, offset, limitBytes: 16384 },
    { enabled: admitted && kind === 'task', gcTime: 0, staleTime: Infinity },
  );
  const rowQuery = trpc.taskRouter.queryTaskFieldRange.useQuery(
    { id: conversationId, field: field === 'output' ? 'output' : 'input', offset, limitBytes: 16384 },
    { enabled: admitted && kind === 'task-row', gcTime: 0, staleTime: Infinity },
  );
  const query = kind === 'conversation' ? conversationQuery : kind === 'task' ? taskQuery : rowQuery;
  return (
    <div>
      {!admitted && <p role="status">{t('chat.history.budget.waiting')}</p>}
      <select
        aria-label={t('chat.history.detail.field')}
        value={field}
        onChange={(event) => {
          setField(event.target.value as Field);
          setOffsets([0]);
        }}
      >
        {(kind === 'task-row' ? ['input', 'output'] : ['content', 'input', 'output', 'streamParts', 'providerMetadata']).map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <p role="status">{query.error?.message ?? (query.isLoading ? t('chat.history.loading') : `${offset} / ${query.data?.totalCharacters ?? 0}`)}</p>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable transcript must be keyboard-focusable so it can be scrolled with the keyboard */}
      <pre tabIndex={0} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 400, overflowY: 'auto' }}>
        {query.data?.text}
      </pre>
      <button type="button" disabled={offsets.length < 2 || query.isFetching} onClick={() => setOffsets((value) => value.slice(0, -1))}>
        {t('chat.history.older')}
      </button>
      <button
        type="button"
        data-durable-range-next
        disabled={query.data?.nextOffset == null || query.isFetching}
        onClick={() => {
          const next = query.data?.nextOffset;
          if (next != null) setOffsets((value) => [...value.slice(-255), next]);
        }}
      >
        {t('chat.history.newer')}
      </button>
      {offsets.length >= 256 && (
        <button type="button" onClick={() => setOffsets([0])}>
          {t('chat.history.detail.start')}
        </button>
      )}
    </div>
  );
}
export function RevealOriginalDocument({ children, onRevealChange }: { children: ReactNode; onRevealChange?: (value: boolean) => void }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <div>
      <p>{t('chat.history.raw.warning')}</p>
      <button
        type="button"
        data-durable-reveal
        onClick={() => {
          const next = !revealed;
          setRevealed(next);
          onRevealChange?.(next);
        }}
      >
        {t(revealed ? 'chat.history.raw.hide' : 'chat.history.raw.reveal')}
      </button>
      {revealed && children}
    </div>
  );
}
function ProtectedSmallDetail({ conversationId, messageId, kind }: { conversationId: UUID; messageId: UUID; kind: 'conversation' | 'task' }) {
  const admitted = useResidentPayloadLease(kind === 'conversation' ? conversationId : `task:${conversationId}`, 2 * 1024 * 1024);
  const conversation = trpc.messageRouter.queryConversationMessageDetail.useQuery(
    { conversationId, messageId },
    { enabled: admitted && kind === 'conversation', gcTime: 0 },
  );
  const task = trpc.messageRouter.queryTaskMessageDetail.useQuery({ taskId: conversationId, messageId }, { enabled: admitted && kind === 'task', gcTime: 0 });
  const query = kind === 'conversation' ? conversation : task;
  const presentation = useMemo(() => {
    if (!query.data) return null;
    const secrets = collectPresentationSecrets(query.data);
    const body = redactPresentationText(messageContentToText(query.data.content), secrets);
    const document = JSON.stringify(redactPresentationValue(query.data, secrets));
    return {
      body: body.length <= 65536 ? body : t('chat.history.preview.deferred'),
      document: document.length <= 65536 ? document : t('chat.history.preview.deferred'),
    };
  }, [query.data]);
  return (
    <div>
      {!admitted && <p role="status">{t('chat.history.budget.waiting')}</p>}
      {query.error && <p role="alert">{query.error.message}</p>}
      {query.isLoading && <p role="status">{t('chat.history.loading')}</p>}
      {presentation && (
        <>
          <AgentMsg agentName={t('components.assistant.4bd9b3')} agentColor="var(--lk-accent)" agentAvatar="◇" body={presentation.body} compact />
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 400, overflowY: 'auto' }}>{presentation.document}</pre>
        </>
      )}
    </div>
  );
}
/** Projection is explicit. Small detail uses full-document redaction; raw ranges require a separate reveal action. */
export function MessageDurableDetails({
  conversationId,
  messageId,
  originalBytes,
  kind = 'conversation',
}: {
  conversationId: UUID;
  messageId: UUID;
  originalBytes: number;
  kind?: OwnerKind;
}) {
  const [open, setOpen] = useState(false);
  const [rawRevealed, setRawRevealed] = useState(false);
  return (
    <details
      open={open}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        if (!event.currentTarget.open) setRawRevealed(false);
      }}
      data-durable-message-detail={messageId}
    >
      <summary>
        {t('chat.history.detail.open')}
        {originalBytes > 0 ? ` (${originalBytes} bytes)` : ''}
      </summary>
      {open && (
        <>
          {!rawRevealed && kind !== 'task-row' && originalBytes <= 65536 && (
            <ProtectedSmallDetail conversationId={conversationId} messageId={messageId} kind={kind} />
          )}
          <RevealOriginalDocument onRevealChange={setRawRevealed}>
            <ContentPage conversationId={conversationId} messageId={messageId} kind={kind} />
          </RevealOriginalDocument>
        </>
      )}
    </details>
  );
}
