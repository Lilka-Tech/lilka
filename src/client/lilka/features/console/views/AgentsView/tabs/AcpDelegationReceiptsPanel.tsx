import { useState } from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

export function AcpDelegationReceiptsPanel(props: { projectId: string; callerId: string }) {
  return <ScopedReceiptsPanel key={`${props.projectId}:${props.callerId}`} {...props} />;
}

function ScopedReceiptsPanel({ projectId, callerId }: { projectId: string; callerId: string }) {
  const [pages, setPages] = useState<Array<string | undefined>>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const [confirm, setConfirm] = useState<{
    id: string;
    createdAt: string;
  } | null>(null);
  const query = trpc.acpRouter.queryDelegationReceipts.useQuery({ projectId, callerId, limit: 25, cursor }, { refetchInterval: 10000 });
  const close = trpc.acpRouter.closeUnknownDelegationReceipt.useMutation({
    onSuccess: async () => {
      setConfirm(null);
      await query.refetch();
    },
  });
  return (
    <section
      aria-label={uiText('qa.acp.receipts.title')}
      style={{
        display: 'grid',
        gap: 8,
        padding: 12,
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
      }}
    >
      <div>
        <strong>{uiText('qa.acp.receipts.title')}</strong>{' '}
        <button type="button" onClick={() => void query.refetch()}>
          {uiText('qa.acp.receipts.refresh')}
        </button>
      </div>
      {query.error ? <p role="alert">{query.error.message}</p> : null}
      {query.isSuccess && !query.data?.items.length ? <p>{uiText('qa.acp.receipts.empty')}</p> : null}
      {query.data?.items.map((receipt) => (
        <div
          key={receipt.id}
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          <code title={receipt.id}>{receipt.id.slice(0, 12)}</code>
          <code title={uiText('qa.acp.receipts.runId')}>{receipt.runId}</code>
          <span title={uiText('qa.acp.receipts.targetIds')}>{receipt.targets.join(', ')}</span>
          <span>{receipt.state === 'reconciled' ? uiText('qa.acp.receipts.unknown') : receipt.state}</span>
          <time>{receipt.createdAt}</time>
          {receipt.state === 'running' && !receipt.active ? (
            <button
              type="button"
              onClick={() => {
                close.reset();
                setConfirm({ id: receipt.id, createdAt: receipt.createdAt });
              }}
            >
              {uiText('qa.acp.receipts.close')}
            </button>
          ) : null}
        </div>
      ))}
      {query.data?.nextCursor ? (
        <button
          type="button"
          onClick={() => {
            setPages([...pages, cursor]);
            setCursor(query.data!.nextCursor!);
          }}
        >
          {uiText('qa.acp.receipts.next')}
        </button>
      ) : null}
      {pages.length ? (
        <button
          type="button"
          onClick={() => {
            setCursor(pages.at(-1));
            setPages(pages.slice(0, -1));
          }}
        >
          {uiText('qa.acp.receipts.previous')}
        </button>
      ) : null}
      <ConfirmDialog
        isOpen={!!confirm}
        title={uiText('qa.acp.receipts.close')}
        message={uiText('qa.acp.receipts.warning')}
        confirmLabel={uiText('qa.acp.receipts.confirm')}
        cancelLabel={uiText('qa.acp.receipts.cancel')}
        variant="primary"
        isPending={close.isPending}
        errorMessage={close.error?.message}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm)
            close.mutate({
              projectId,
              callerId,
              id: confirm.id,
              expectedCreatedAt: confirm.createdAt,
              confirmation: 'close-unknown-without-reexecution',
            });
        }}
      />
    </section>
  );
}
