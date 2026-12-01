import { useEffect, useRef, useState } from 'react';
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
  const [autoAdoptFailed, setAutoAdoptFailed] = useState(false);
  const repositories = worktrees.data?.repositories ?? [];
  const ready = assigned || Boolean(existing.data) || (existing.data === null && Boolean(worktrees.data) && !repositories.length);
  useEffect(() => onReadyChange(ready), [onReadyChange, ready]);
  const save = trpc.worktreeRouter.setOwnerWorkspace.useMutation({
    onSuccess: (selection) => {
      utils.worktreeRouter.getOwnerWorkspace.setData(owner, selection);
      setAssigned(true);
      void utils.conversationRouter.queryConversationById.invalidate({ id: conversationId });
    },
    onError: () => setAutoAdoptFailed(true),
  });

  // The conversation should use the workspace the user is already on (the current
  // checkout) instead of interrupting the chat with a picker. When there is no
  // binding yet, auto-adopt each repository's main worktree (the current checkout)
  // and only fall back to the manual picker if that is impossible.
  const mainMembers = repositories.flatMap((repository) => {
    const selectedPath = worktrees.data?.selection?.members.find((member) => member.repositoryPath === repository.repositoryPath)?.worktreePath;
    const main =
      repository.worktrees.find((worktree) => worktree.worktreePath === selectedPath) ??
      repository.worktrees.find((worktree) => worktree.isMain) ??
      repository.worktrees[0];
    return main
      ? [toWorkspaceSelectionInput({ ...main, repositoryPath: repository.repositoryPath, repositoryRelativePath: repository.repositoryRelativePath })]
      : [];
  });
  const canAutoAdopt = repositories.length > 0 && mainMembers.length === repositories.length;
  // Attempt auto-adoption at most once per conversation, driven by whether the
  // worktree snapshot has resolved and a current checkout is derivable.
  const worktreesResolved = existing.data === null && Boolean(worktrees.data);
  const adoptedRef = useRef<string | null>(null);
  const mainMembersRef = useRef(mainMembers);
  mainMembersRef.current = mainMembers;
  useEffect(() => {
    if (!worktreesResolved || !canAutoAdopt || autoAdoptFailed || assigned) return;
    if (adoptedRef.current === conversationId) return;
    adoptedRef.current = conversationId;
    save.mutate({ kind: 'conversation', id: conversationId, selection: { version: 1, members: mainMembersRef.current } });
  }, [worktreesResolved, canAutoAdopt, autoAdoptFailed, assigned, conversationId, save]);

  if (ready) return null;
  // While auto-adopting the current checkout, do not flash the manual picker.
  if (canAutoAdopt && !autoAdoptFailed) return null;
  const error = existing.error ?? worktrees.error ?? save.error;
  const members = repositories.flatMap((repository) => {
    const member = repository.worktrees.find((worktree) => worktree.worktreePath === selected[repository.repositoryPath]);
    return member ? [toWorkspaceSelectionInput(member)] : [];
  });
  return (
    <section aria-label={t('chat.workspace.local.title')} className="mx-5 my-2 flex flex-col gap-2 text-xs">
      <p className="text-fg-2">{t('chat.workspace.local.description')}</p>
      {repositories.map((repository) => (
        <label key={repository.repositoryPath} className="flex flex-col gap-1">
          <span className="font-medium">
            {repository.repositoryRelativePath?.trim() || repository.repositoryPath.split('/').filter(Boolean).at(-1) || repository.repositoryPath}
          </span>
          <select
            aria-label={t('chat.workspace.local.choose')}
            value={selected[repository.repositoryPath] ?? ''}
            disabled={save.isPending}
            onChange={(event) => setSelected((current) => ({ ...current, [repository.repositoryPath]: event.target.value }))}
            className="w-full rounded border border-bd bg-bg-input px-2 py-1"
          >
            <option value="" disabled>
              {t('chat.workspace.local.choose')}
            </option>
            {repository.worktrees.map((worktree) => (
              <option key={worktree.worktreePath} value={worktree.worktreePath}>
                {worktree.branch?.trim() ? `${worktree.branch} · ${worktree.worktreePath}` : worktree.worktreePath}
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
