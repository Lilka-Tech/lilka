import { useState } from 'react';
import { useResidentPayloadLease } from '@/client/lilka/hooks/useResidentPayloadLease';
import { t } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { RevealOriginalDocument } from './MessagesList/MessageDurableDetails';

export type ClosedDetailsPage = {
  conversationId: string;
  runId: string;
  text: string;
  offset: number;
  nextOffset: number | null;
  totalCharacters: number;
  totalBytes: number;
  sourceVersion: string;
  status: string;
  encoding: string;
};
/** Guard before rendering original documents, including RPC ownership and byte ceilings. */
export function validateClosedDetailsPage(
  page: ClosedDetailsPage,
  owner: { conversationId: string; runId: string; offset: number; sourceVersion?: string },
): void {
  if (page.conversationId !== owner.conversationId || page.runId !== owner.runId) throw Error('CLOSED_DETAILS_FOREIGN_RESPONSE');
  if (
    page.offset !== owner.offset ||
    page.encoding !== 'utf8' ||
    typeof page.sourceVersion !== 'string' ||
    !page.sourceVersion ||
    page.sourceVersion.length > 256 ||
    (owner.sourceVersion && owner.sourceVersion !== page.sourceVersion)
  )
    throw Error('CLOSED_DETAILS_SOURCE_CHANGED');
  if (
    typeof page.text !== 'string' ||
    page.text.length > 65536 ||
    new TextEncoder().encode(page.text).byteLength > 65536 ||
    !Number.isSafeInteger(page.totalBytes) ||
    page.totalBytes > 1024 * 1024 ||
    page.totalBytes < 0
  )
    throw Error('CLOSED_DETAILS_PAGE_OVERSIZE');
  if (
    !Number.isSafeInteger(page.totalCharacters) ||
    page.totalCharacters < owner.offset ||
    (page.nextOffset !== null && (!Number.isSafeInteger(page.nextOffset) || page.nextOffset <= owner.offset || page.nextOffset > page.totalCharacters))
  )
    throw Error('CLOSED_DETAILS_INVALID_CURSOR');
}
function OriginalClosedPage({ conversationId, runId }: { conversationId: string; runId: string }) {
  const [offset, setOffset] = useState(0),
    [sourceVersion, setSourceVersion] = useState<string>(),
    [previous, setPrevious] = useState<number[]>([]);
  // RPC/query cache, text node and previous/current render copies, not only UTF8 source bytes.
  const admitted = useResidentPayloadLease(conversationId, 512 * 1024);
  const query = trpc.messageRouter.queryConversationClosedExecutionDetails.useQuery(
    { conversationId, runId, offset, ...(sourceVersion ? { sourceVersion } : {}) },
    { enabled: admitted, gcTime: 0, trpc: { abortOnUnmount: true } },
  );
  let problem: string | undefined;
  if (query.data)
    try {
      validateClosedDetailsPage(query.data, { conversationId, runId, offset, sourceVersion });
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
  const data = !problem ? query.data : undefined;
  return (
    <div data-closed-details-page>
      {!admitted && <p role="status">{t('chat.history.budget.waiting')}</p>}
      {(query.error || problem) && <p role="alert">{problem ?? query.error?.message}</p>}
      {query.isLoading && admitted && <p role="status">{t('chat.history.loading')}</p>}
      {data && (
        <>
          <p>
            {data.offset} / {data.totalCharacters} · {data.totalBytes} {t('chat.history.details.bytes')}
          </p>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 320, overflow: 'auto' }}>{data.text}</pre>
        </>
      )}
      <button
        type="button"
        disabled={!previous.length || query.isFetching}
        onClick={() => {
          const positions = [...previous];
          setOffset(positions.pop() ?? 0);
          setPrevious(positions);
        }}
      >
        {t('chat.history.newer')}
      </button>
      <button
        type="button"
        disabled={!data || data.nextOffset === null || query.isFetching || previous.length >= 128}
        onClick={() => {
          if (!data || data.nextOffset === null) return;
          setSourceVersion(data.sourceVersion);
          setPrevious((value) => [...value, offset]);
          setOffset(data.nextOffset);
        }}
      >
        {t('chat.history.older')}
      </button>
    </div>
  );
}
/** Original closed state is fetched only after an explicit reveal, never in the live background. */
export function ClosedExecutionDetails({ conversationId, runId }: { conversationId: string; runId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details data-closed-execution-details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('chat.history.details')}</summary>
      {open && (
        <RevealOriginalDocument>
          <OriginalClosedPage key={`${conversationId}:${runId}`} conversationId={conversationId} runId={runId} />
        </RevealOriginalDocument>
      )}
    </details>
  );
}
