import { type CSSProperties, useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type ChatDraftSender, type ChatFirstSendInterceptPayload, ChatPage } from '@/client/lilka/features/chat/ChatPage';
import type { ChatComposerAttachment, CommandInvocation } from '@/client/lilka/features/chat/components/ChatComposer';
import { ActiveProjectWorkProvider } from '@/client/lilka/features/projects/contexts/ActiveProjectWorkContext';
import { lilkagentSettingsPath } from '@/client/lilka/features/settings/settings-navigation';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { HomeOnboardingThread, HomeWelcomeMessage } from './HomeOnboardingThread';
import {
  clearHomePendingOnboarding,
  createPendingOnboarding,
  createProactiveOnboarding,
  type HomePendingOnboarding,
  hasPendingOnboardingMessage,
  patchHomePendingOnboarding,
  readHomePendingAttachments,
  readHomePendingOnboarding,
  setHomePendingAttachments,
  writeHomePendingOnboarding,
} from './home-onboarding-state';
import { findGlobalLilkagent, isLilkagentConfigured } from './lilkagent-onboarding.helpers';

const pageStyle: CSSProperties = { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 };

/**
 * Home is the primary chat exclusively with the global `lilkagent`:
 * old chats on the left, a bottom-aligned prompt input on every visit, a
 * proactive in-chat onboarding thread whenever `lilkagent` has no model or ACP
 * configured, and a welcome greeting when there are no Home conversations yet.
 * Pending onboarding state is persisted across route switches so the user's
 * progress or queued message is never lost if they navigate away and return.
 */
export function HomePage() {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const lilkagent = useMemo(() => findGlobalLilkagent((agentsQuery.data ?? []) as AgentResponse[]), [agentsQuery.data]);
  const lilkagentConfigured = isLilkagentConfigured(lilkagent);
  const executorReadinessQuery = trpc.messageRouter.queryExecutorReadiness.useQuery(
    { agentId: lilkagent?.id ?? '' },
    { enabled: Boolean(lilkagent?.id && lilkagentConfigured), staleTime: 30_000 },
  );
  const { conversations, isLoading: isLoadingConversations } = useConversations({ surface: 'chat', scope: 'home' });
  const homeConversations = useMemo(() => conversations.filter((conversation) => conversation.kind !== ConversationKind.AGENCY), [conversations]);
  const hasNoHomeConversations = !isLoadingConversations && homeConversations.length === 0;

  const [pendingOnboarding, setPendingOnboarding] = useState<HomePendingOnboarding | null>(() => readHomePendingOnboarding());
  const draftSenderRef = useRef<ChatDraftSender | null>(null);

  const handleReadyDraftSender = useCallback((sender: ChatDraftSender | null) => {
    draftSenderRef.current = sender;
  }, []);

  const queueMessageForOnboarding = useCallback(
    (payload: { text: string; attachments: ChatComposerAttachment[]; command?: CommandInvocation; agentId?: string }) => {
      const existing = readHomePendingOnboarding();
      const next: HomePendingOnboarding = existing
        ? { ...existing, text: payload.text, agentId: payload.agentId || existing.agentId || lilkagent?.id || '' }
        : createPendingOnboarding({ text: payload.text, agentId: payload.agentId || lilkagent?.id || '' });
      setHomePendingAttachments(payload.attachments, payload.command);
      writeHomePendingOnboarding(next);
      setPendingOnboarding(next);
    },
    [lilkagent?.id],
  );

  const handleInterceptFirstSend = useCallback(
    async (payload: ChatFirstSendInterceptPayload) => {
      if (!isLilkagentConfigured(lilkagent)) {
        queueMessageForOnboarding(payload);
        return true;
      }
      if (lilkagent?.id) {
        try {
          const readiness = await trpcClient.messageRouter.queryExecutorReadiness.query({ agentId: lilkagent.id });
          if (readiness.status === 'unavailable') {
            queueMessageForOnboarding(payload);
            return true;
          }
        } catch {
          // If readiness check fails transiently, fall through to normal send error handling.
        }
      }
      return false;
    },
    [lilkagent, queueMessageForOnboarding],
  );

  const handleUpdatePendingState = useCallback(
    (patch: Partial<HomePendingOnboarding>) => {
      const next = patchHomePendingOnboarding(patch, lilkagent?.id);
      if (next) setPendingOnboarding(next);
    },
    [lilkagent?.id],
  );

  const handleConfigured = useCallback(
    async (agentId: string) => {
      const queued = pendingOnboarding ?? readHomePendingOnboarding();
      const { attachments, command } = readHomePendingAttachments();
      clearHomePendingOnboarding();
      setPendingOnboarding(null);
      await Promise.all([utils.agentRouter.queryAgents.invalidate(), utils.messageRouter.queryExecutorReadiness.invalidate()]);
      if (!queued || (!queued.text.trim() && attachments.length === 0)) return;
      const sender = draftSenderRef.current;
      if (sender) {
        await sender({
          agentId: agentId || queued.agentId,
          text: queued.text,
          attachments,
          command,
        });
      }
    },
    [pendingOnboarding, utils.agentRouter.queryAgents, utils.messageRouter.queryExecutorReadiness],
  );

  const handleResetEmptyOverride = useCallback(() => {
    clearHomePendingOnboarding();
    setPendingOnboarding(null);
  }, []);

  const agentsReady = !agentsQuery.isLoading;
  const executorUnavailable = Boolean(lilkagentConfigured && executorReadinessQuery.data?.status === 'unavailable');
  const needsProactiveOnboarding = Boolean(agentsReady && (!lilkagentConfigured || executorUnavailable));
  const hasQueuedPendingMessage = hasPendingOnboardingMessage(pendingOnboarding);
  const showOnboardingThread = Boolean(hasQueuedPendingMessage || needsProactiveOnboarding);
  const activeOnboarding = useMemo(() => pendingOnboarding ?? createProactiveOnboarding(lilkagent?.id), [lilkagent?.id, pendingOnboarding]);

  const handleOpenLilkagentSettings = useCallback(() => {
    navigate(lilkagentSettingsPath());
  }, [navigate]);

  return (
    <ActiveProjectWorkProvider activeSurface={null}>
      <div style={pageStyle}>
        <ChatPage
          embeddedInWorkShell
          hideContextNav
          openInLocalDraft
          homeMode
          defaultDraftTitle={showOnboardingThread || hasNoHomeConversations ? 'Welcome to Lilka' : undefined}
          onInterceptFirstSend={handleInterceptFirstSend}
          onReadyDraftSender={handleReadyDraftSender}
          onResetEmptyOverride={handleResetEmptyOverride}
          emptyMainOverride={
            showOnboardingThread ? (
              <HomeOnboardingThread
                pending={activeOnboarding}
                agent={lilkagent}
                onUpdatePending={handleUpdatePendingState}
                onConfigured={handleConfigured}
                onQueueUserMessage={queueMessageForOnboarding}
                onOpenSettings={handleOpenLilkagentSettings}
              />
            ) : undefined
          }
          emptyThreadHeader={
            !showOnboardingThread && agentsReady && hasNoHomeConversations ? <HomeWelcomeMessage onOpenSettings={handleOpenLilkagentSettings} /> : undefined
          }
        />
      </div>
    </ActiveProjectWorkProvider>
  );
}
