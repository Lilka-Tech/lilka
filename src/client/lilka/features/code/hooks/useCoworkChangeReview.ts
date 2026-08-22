import { useCallback, useMemo, useRef } from 'react';
import {
  type CommentKey,
  type CommentsMap,
  type ReviewCommentContext,
  makeCommentKey,
} from '@/client/lilka/features/chat/components/ChangesPanel';
import { isReviewCommentAttachment, type ReviewCommentAttachment } from '@/client/lilka/features/chat/components/ChatComposer';
import { useCoworkWorkspace } from '@/client/lilka/features/code/contexts/CoworkWorkspaceContext';
import type { ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';
import { reviewCommentsForScope } from '@/client/lilka/features/code/utils/coworkReviewComments';
import { trpc } from '@/client/lilka/service';

export function useCoworkChangeReview(pendingScopes: ProjectScopeSummary[]) {
  const cowork = useCoworkWorkspace();
  const pendingFeedbackQueue = useRef<Promise<unknown>>(Promise.resolve());

  const integrateScope = trpc.changeScopeRouter.integrateNow.useMutation();
  const setScopePendingFeedback = trpc.changeScopeRouter.setPendingFeedback.useMutation();
  const utils = trpc.useUtils();

  const scopeDiffQueries = trpc.useQueries((t) =>
    pendingScopes.map((scope) => t.changeScopeRouter.queryChangeScopeDiff({ scopeId: scope.id }, { enabled: Boolean(cowork), staleTime: 1_000 })),
  );

  const scopeDiffById = useMemo(() => {
    const map = new Map<string, (typeof scopeDiffQueries)[number]['data']>();
    pendingScopes.forEach((scope, index) => {
      map.set(scope.id, scopeDiffQueries[index]?.data);
    });
    return map;
  }, [pendingScopes, scopeDiffQueries]);

  const comments = useMemo<CommentsMap>(() => {
    if (!cowork) return new Map();
    return new Map(
      cowork.draftAttachments.filter(isReviewCommentAttachment).map((attachment) => [makeCommentKey(attachment), attachment.comment]),
    );
  }, [cowork]);

  const updatePendingFeedback = useCallback(
    (scopeId: string, pending: boolean) => {
      pendingFeedbackQueue.current = pendingFeedbackQueue.current
        .catch(() => undefined)
        .then(() => setScopePendingFeedback.mutateAsync({ scopeId, pending }));
      return pendingFeedbackQueue.current;
    },
    [setScopePendingFeedback],
  );

  const handleAddComment = useCallback(
    (scopeId: string, key: CommentKey, text: string, context: ReviewCommentContext) => {
      if (!cowork) return;
      const scopeDiff = scopeDiffById.get(scopeId);
      if (!scopeDiff?.snapshotId || scopeDiff.changeVersion == null) return;
      const attachment: ReviewCommentAttachment = {
        kind: 'review-comment',
        id: `review:${scopeDiff.snapshotId}:${key}`,
        ...context,
        comment: text,
        revisionId: scopeDiff.snapshotId,
        diffVersion: scopeDiff.snapshotId,
        scopeId,
        snapshotId: scopeDiff.snapshotId,
        changeVersion: scopeDiff.changeVersion,
      };
      cowork.setDraftAttachments((prev) => [...prev.filter((item) => item.id !== attachment.id), attachment]);
      updatePendingFeedback(scopeId, true);
    },
    [cowork, scopeDiffById, updatePendingFeedback],
  );

  const handleRemoveComment = useCallback(
    (scopeId: string, key: CommentKey) => {
      if (!cowork) return;
      cowork.setDraftAttachments((prev) => {
        const next = prev.filter((item) => !isReviewCommentAttachment(item) || makeCommentKey(item) !== key);
        updatePendingFeedback(scopeId, reviewCommentsForScope(next, scopeId));
        return next;
      });
    },
    [cowork, updatePendingFeedback],
  );

  const handleIntegrate = useCallback(
    (scopeId: string) => {
      integrateScope.mutate(
        { scopeId },
        {
          onSuccess: () => {
            void utils.changeScopeRouter.queryProjectChangeIndex.invalidate();
            void utils.changeScopeRouter.queryChangeScopeDiff.invalidate({ scopeId });
          },
        },
      );
    },
    [integrateScope, utils.changeScopeRouter.queryChangeScopeDiff, utils.changeScopeRouter.queryProjectChangeIndex],
  );

  const commentsEnabledForScope = useCallback(
    (scope: ProjectScopeSummary) =>
      Boolean(
        cowork &&
          cowork.category === 'chat' &&
          scope.owner.kind === 'agent_run' &&
          (cowork.selectedConversationId === scope.owner.conversationId ||
            cowork.resolvedConversationId === scope.owner.conversationId),
      ),
    [cowork],
  );

  return {
    comments,
    scopeDiffById,
    handleAddComment,
    handleRemoveComment,
    handleIntegrate,
    commentsEnabledForScope,
    isIntegrating: integrateScope.isPending,
  };
}
