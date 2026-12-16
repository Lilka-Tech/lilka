import { useState } from 'react';
import { useResidentPayloadLease } from '@/client/lilka/hooks/useResidentPayloadLease';
import { t } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { RevealOriginalDocument } from './MessageDurableDetails';
import styles from './MessagesList.module.css';

function Range({ id, checkpointId }: { id: string; checkpointId: string }) {
  const admitted = useResidentPayloadLease(id, 64 * 1024);
  const [field, setField] = useState<'summary' | 'sourceReferences'>('summary');
  const [offset, setOffset] = useState(0);
  const query = trpc.conversationRouter.queryConversationCheckpointRange.useQuery(
    { id, checkpointId, field, offset, limitBytes: 16384 },
    { enabled: admitted, gcTime: 0 },
  );
  return (
    <div>
      {!admitted && <p role="status">{t('chat.history.budget.waiting')}</p>}
      <select
        aria-label={t('chat.history.detail.field')}
        value={field}
        onChange={(event) => {
          setField(event.target.value as typeof field);
          setOffset(0);
        }}
      >
        <option value="summary">{t('chat.history.checkpoint.field.summary')}</option>
        <option value="sourceReferences">{t('chat.history.checkpoint.field.sourceReferences')}</option>
      </select>
      {query.error && <p role="alert">{query.error.message}</p>}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable transcript must be keyboard-focusable so it can be scrolled with the keyboard */}
      <pre tabIndex={0} className={styles.preHistory}>
        {query.data?.text}
      </pre>
      <p role="status">
        {offset} / {query.data?.totalCharacters ?? 0}
      </p>
      <button type="button" disabled={offset === 0 || query.isFetching} onClick={() => setOffset((value) => Math.max(0, value - 4096))}>
        {t('chat.history.older')}
      </button>
      <button
        type="button"
        disabled={query.data?.nextOffset == null || query.isFetching}
        onClick={() => {
          if (query.data?.nextOffset != null) setOffset(query.data.nextOffset);
        }}
      >
        {t('chat.history.newer')}
      </button>
    </div>
  );
}
function CheckpointRow({ id, checkpoint }: { id: string; checkpoint: { id: string; version: number; summary: string; sourceMessageCount: number } }) {
  const [open, setOpen] = useState(false);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        #{checkpoint.version} · {checkpoint.sourceMessageCount} · {t('chat.history.detail.open')}
      </summary>
      <p>{checkpoint.summary}</p>
      {open && (
        <RevealOriginalDocument>
          <Range id={id} checkpointId={checkpoint.id} />
        </RevealOriginalDocument>
      )}
    </details>
  );
}
function Page({ id }: { id: string }) {
  const admitted = useResidentPayloadLease(id, 256 * 1024);
  const [versions, setVersions] = useState<Array<number | undefined>>([undefined]);
  const query = trpc.conversationRouter.queryConversationCheckpointPage.useQuery(
    { id, beforeVersion: versions.at(-1), limit: 32 },
    { enabled: admitted, gcTime: 0 },
  );
  return (
    <div>
      {!admitted && <p role="status">{t('chat.history.budget.waiting')}</p>}
      {query.error && <p role="alert">{query.error.message}</p>}
      {query.data?.checkpoints.map((checkpoint) => (
        <CheckpointRow key={checkpoint.id} id={id} checkpoint={checkpoint} />
      ))}
      <button
        type="button"
        disabled={query.data?.nextVersion == null || query.isFetching}
        onClick={() => {
          if (query.data?.nextVersion != null) setVersions((value) => [...value.slice(-63), query.data!.nextVersion!]);
        }}
      >
        {t('chat.history.older')}
      </button>
      <button type="button" disabled={versions.length < 2 || query.isFetching} onClick={() => setVersions((value) => value.slice(0, -1))}>
        {t('chat.history.newer')}
      </button>
    </div>
  );
}
export function ConversationCheckpointHistory({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details className={styles.checkpoint} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className={styles.checkpointSummary}>{t('chat.history.checkpoints')}</summary>
      {open && <Page id={id} />}
    </details>
  );
}
