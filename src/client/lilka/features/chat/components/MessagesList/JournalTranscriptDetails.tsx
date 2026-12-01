import { useEffect, useState } from 'react';
import { useResidentPayloadLease } from '@/client/lilka/hooks/useResidentPayloadLease';
import { t } from '@/client/lilka/i18n';
import { trpcClient } from '@/client/lilka/service';
import { logicalPayloadUpperBytes } from '@/client/lilka/utils/stream-presentation-budget';
import { journalTranscriptReferenceFromParts } from '@/server/shared/helpers/journal-transcript-reference';
import type { JournalTranscriptReferencePart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';

type Cursor = { afterSequence: number; afterPartIndex: number };
type JournalPage = {
  messageId: string;
  ownerId: string;
  source: JournalTranscriptReferencePart;
  representation: 'journal-redacted';
  parts: Array<{ sequence: number; partIndex: number; payload: unknown }>;
  nextCursor: Cursor | null;
  done: boolean;
};
export function journalSourceIdentity(source: JournalTranscriptReferencePart) {
  return JSON.stringify([
    source.version,
    source.executionId,
    source.throughSequence,
    source.ownerKind,
    source.ownerKind === 'task' ? source.taskInputMessageId : null,
  ]);
}
export function validateJournalDetailsPage(
  value: unknown,
  { ownerId, messageId, source, cursor }: { ownerId: string; messageId: string; source: JournalTranscriptReferencePart; cursor?: Cursor },
): JournalPage {
  if (!value || typeof value !== 'object') throw Error('JOURNAL_DETAIL_INVALID');
  const page = value as JournalPage;
  if (page.ownerId !== ownerId || page.messageId !== messageId || page.representation !== 'journal-redacted') throw Error('JOURNAL_DETAIL_FOREIGN_RESPONSE');
  const actual = journalTranscriptReferenceFromParts([page.source]);
  if (!actual || journalSourceIdentity(actual) !== journalSourceIdentity(source)) throw Error('JOURNAL_DETAIL_SOURCE_CHANGED');
  if (!Array.isArray(page.parts) || page.parts.length > 512 || typeof page.done !== 'boolean' || logicalPayloadUpperBytes(page, 128 * 1024 + 1) > 128 * 1024)
    throw Error('JOURNAL_DETAIL_OVERSIZE');
  let previous = cursor;
  for (const part of page.parts) {
    if (
      !Number.isSafeInteger(part.sequence) ||
      !Number.isSafeInteger(part.partIndex) ||
      part.sequence < 0 ||
      part.sequence > source.throughSequence ||
      part.partIndex < 0 ||
      (previous && (part.sequence < previous.afterSequence || (part.sequence === previous.afterSequence && part.partIndex <= previous.afterPartIndex)))
    )
      throw Error('JOURNAL_DETAIL_CURSOR_INVALID');
    previous = { afterSequence: part.sequence, afterPartIndex: part.partIndex };
  }
  if (page.nextCursor) {
    const next = page.nextCursor;
    if (!page.parts.length || !previous || next.afterSequence !== previous.afterSequence || next.afterPartIndex !== previous.afterPartIndex || page.done)
      throw Error('JOURNAL_DETAIL_CURSOR_INVALID');
  } else if (!page.done) throw Error('JOURNAL_DETAIL_CURSOR_INVALID');
  return page;
}
function JournalPageView({
  ownerId,
  messageId,
  source,
  kind,
}: {
  ownerId: UUID;
  messageId: UUID;
  source: JournalTranscriptReferencePart;
  kind: 'conversation' | 'task';
}) {
  const admitted = useResidentPayloadLease(kind === 'task' ? `task:${ownerId}` : ownerId, 256 * 1024),
    [cursors, setCursors] = useState<Array<Cursor | undefined>>([undefined]),
    [page, setPage] = useState<JournalPage | null>(null),
    [error, setError] = useState<string | null>(null),
    [loading, setLoading] = useState(false);
  const cursor = cursors.at(-1),
    identity = journalSourceIdentity(source);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refetch on the stable owner/message/identity keys plus the cursor fingerprint; `cursor`/`source` identity is intentionally distilled
  useEffect(() => {
    if (!admitted) return;
    const abort = new AbortController();
    let current = true;
    setPage(null);
    setError(null);
    setLoading(true);
    const request =
      kind === 'task'
        ? trpcClient.messageRouter.queryTaskMessageJournalPage.query({ taskId: ownerId, messageId, ...cursor }, { signal: abort.signal })
        : trpcClient.messageRouter.queryConversationMessageJournalPage.query({ conversationId: ownerId, messageId, ...cursor }, { signal: abort.signal });
    void request
      .then((value) => {
        if (current) setPage(validateJournalDetailsPage(value, { ownerId, messageId, source, cursor }));
      })
      .catch((cause) => {
        if (current) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
      abort.abort();
    };
  }, [ownerId, messageId, kind, identity, cursor?.afterSequence, cursor?.afterPartIndex, admitted]);
  return (
    <div data-journal-detail-page>
      {!admitted && <p role="status">{t('chat.history.budget.waiting')}</p>}
      {loading && <p role="status">{t('chat.history.loading')}</p>}
      {error && <p role="alert">{error}</p>}
      {page && (
        <>
          <p role="status">
            {t('chat.history.journal.page')} {page.parts.length}
          </p>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable transcript must be keyboard-focusable so it can be scrolled with the keyboard */}
          <pre tabIndex={0} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 400, overflowY: 'auto' }}>
            {JSON.stringify(page.parts, null, 2)}
          </pre>
        </>
      )}
      <button type="button" disabled={loading || cursors.length < 2} onClick={() => setCursors((value) => value.slice(0, -1))}>
        {t('chat.history.older')}
      </button>
      <button
        type="button"
        data-journal-next
        disabled={loading || !page?.nextCursor}
        onClick={() => {
          if (page?.nextCursor) setCursors((value) => [...value.slice(-255), page.nextCursor!]);
        }}
      >
        {t('chat.history.newer')}
      </button>
      {cursors.length >= 256 && (
        <button type="button" onClick={() => setCursors([undefined])}>
          {t('chat.history.detail.start')}
        </button>
      )}
    </div>
  );
}
function JournalTranscriptDetailsBody({
  ownerId,
  messageId,
  parts,
  kind = 'conversation',
}: {
  ownerId: UUID;
  messageId: UUID;
  parts: unknown;
  kind?: 'conversation' | 'task';
}) {
  const [open, setOpen] = useState(false);
  let source: JournalTranscriptReferencePart | undefined;
  try {
    source = journalTranscriptReferenceFromParts(parts);
  } catch {
    return <p role="alert">{t('chat.history.journal.error.referenceInvalid')}</p>;
  }
  if (!source) return null;
  if ((kind === 'task') !== (source.ownerKind === 'task')) return <p role="alert">{t('chat.history.journal.error.ownerKindInvalid')}</p>;
  return (
    <details data-journal-transcript-detail={messageId} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('chat.history.journal.open')}</summary>
      <p>{t('chat.history.journal.redacted')}</p>
      {open && (
        <JournalPageView
          key={`${kind}:${ownerId}:${messageId}:${journalSourceIdentity(source)}`}
          ownerId={ownerId}
          messageId={messageId}
          source={source}
          kind={kind}
        />
      )}
    </details>
  );
}

export function JournalTranscriptDetails(props: { ownerId: UUID; messageId: UUID; parts: unknown; kind?: 'conversation' | 'task' }) {
  let identity = 'invalid';
  try {
    const ref = journalTranscriptReferenceFromParts(props.parts);
    identity = ref ? journalSourceIdentity(ref) : 'legacy';
  } catch {}
  return <JournalTranscriptDetailsBody key={`${props.kind ?? 'conversation'}:${props.ownerId}:${props.messageId}:${identity}`} {...props} />;
}
