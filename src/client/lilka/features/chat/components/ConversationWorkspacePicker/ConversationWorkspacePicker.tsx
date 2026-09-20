import { useEffect, useState } from 'react';
import { toWorkspaceSelectionInput } from '@/client/lilka/features/projects/views/workspace-selection-input';
import { t } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

/** Local execution binding is intentionally absent from shared conversation files. */
export function ConversationWorkspacePicker({
  conversationId,
  projectId,
  onReadyChange,
}: {
  conversationId: string;
  projectId: string;
  onReadyChange: (ready: boolean) => void;
}) {
  const utils = trpc.useUtils();
  const owner = { kind: 'conversation' as const, id: conversationId };
  const existing = trpc.worktreeRouter.getOwnerWorkspace.useQuery(owner);
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery({ projectId }, { enabled: existing.data === null });
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [assigned, setAssigned] = useState(false);
  const repositories = worktrees.data?.repositories ?? [];
  const ready = assigned || Boolean(existing.data) || (existing.data === null && Boolean(worktrees.data) && !repositories.length);
  useEffect(() => onReadyChange(ready), [onReadyChange, ready]);
  const save = trpc.worktreeRouter.setOwnerWorkspace.useMutation({
    onSuccess: (selection) => {
      utils.worktreeRouter.getOwnerWorkspace.setData(owner, selection);
      setAssigned(true);
      void utils.conversationRouter.queryConversationById.invalidate({ id: conversationId });
    },
  });
  if (ready) return null;
  const error = existing.error ?? worktrees.error ?? save.error;
  const members = repositories.flatMap((repository) => {
    const member = repository.worktrees.find((worktree) => worktree.worktreePath === selected[repository.repositoryPath]);
    return member ? [toWorkspaceSelectionInput(member)] : [];
  });
  return (
    <section aria-label={t('chat.workspace.local.title')} className="mx-5 my-2 flex flex-col gap-2 text-xs">
      <p>{t('chat.workspace.local.description')}</p>
      {repositories.map((repository) => (
        <label key={repository.repositoryPath} className="flex flex-col gap-1">
          <span>{repository.repositoryRelativePath || repository.repositoryPath.split('/').at(-1)}</span>
          <select
            aria-label={t('chat.workspace.local.choose')}
            value={selected[repository.repositoryPath] ?? ''}
            disabled={save.isPending}
            onChange={(event) => setSelected((current) => ({ ...current, [repository.repositoryPath]: event.target.value }))}
            className="rounded border border-bd bg-bg-input px-2 py-1"
          >
            <option value="" disabled>
              {t('chat.workspace.local.choose')}
            </option>
            {repository.worktrees.map((worktree) => (
              <option key={worktree.worktreePath} value={worktree.worktreePath}>
                {worktree.branch || worktree.worktreePath} · {worktree.worktreePath}
              </option>
            ))}
          </select>
        </label>
      ))}
      {error && (
        <p role="alert" className="text-err">
          {error.message}
        </p>
      )}
      <button
        type="button"
        disabled={!repositories.length || members.length !== repositories.length || save.isPending}
        className="self-start rounded border border-bd px-3 py-1 disabled:opacity-50"
        onClick={() => save.mutate({ ...owner, selection: { version: 1, members } })}
      >
        {t('chat.workspace.local.use')}
      </button>
    </section>
  );
}
