import { useCallback, useMemo, useState } from 'react';
import type { ProjectScope } from '@/client/lilka/features/projects/types';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import type { EntitySelection } from '../types';

function responseText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function updatedAtMs(conversation: ConversationListItemResponse): number {
  const value = new Date(conversation.updatedAt).getTime();
  return Number.isFinite(value) ? value : 0;
}

/** Most recently updated CHAT-surface conversation matching this target, if any. */
export function findReusableConversation(
  conversations: ConversationListItemResponse[],
  kind: ConversationKind,
  targetId: string,
): ConversationListItemResponse | null {
  const candidates = conversations.filter((conversation) => conversation.kind === kind && conversation.targetId === targetId);
  if (candidates.length === 0) return null;
  return candidates.reduce((latest, candidate) => (updatedAtMs(candidate) > updatedAtMs(latest) ? candidate : latest));
}

export interface UseCodeChatTargetResult {
  /** Currently selected agent/agency target (WorkLauncherMenu selection). */
  selection: EntitySelection | null;
  /** Persisted conversation id backing the current AGENT selection. `null` while resolving or unset. */
  activeConversationId: string | null;
  /** True while create-or-reuse lookup for a freshly picked agent is in flight. */
  isResolving: boolean;
  /** Error message from the last create-or-reuse attempt, if it failed. */
  resolveError: string | null;
  startChat: (agent: AgentResponse) => void;
  openConversation: (conversation: Pick<ConversationListItemResponse, 'id' | 'kind' | 'targetId' | 'targetName' | 'title'>) => void;
  startTask: (agency: AgencyResponse) => void;
}

/**
 * useCodeChatTarget — bridges the Cowork dock's `WorkLauncherMenu` target
 * selection to a persisted conversation row (04.2-T1/T3). Selecting an agent
 * reuses the most recently updated CHAT-surface `AGENT` conversation for that
 * agent within the current project scope (or, without a project, among
 * conversations with no project) instead of always creating a new row — this
 * keeps a single active thread per target, matching the pre-migration
 * behavior, while the conversation itself is a normal row visible in
 * `ChatPage`/`ChatSidebar` (no isolated Cowork-only storage).
 *
 * Agency selections open `AgencyTaskWorkspace` in the Cowork dock. In project
 * scope, use the project **Agências** tab for kanban monitoring and task creation.
 */
export function useCodeChatTarget(projectScope?: ProjectScope | null): UseCodeChatTargetResult {
  const projectId = projectScope?.projectId;
  const { conversations: globalConversations, create } = useConversations({ surface: 'chat' });
  const { conversations: projectConversations } = useProjectConversations(projectId);

  const scopedConversations = useMemo<ConversationListItemResponse[]>(() => {
    if (projectId) return projectConversations.filter((conversation) => (conversation.surface ?? ConversationSurface.CHAT) === ConversationSurface.CHAT);
    return globalConversations.filter((conversation) => !conversation.projectId);
  }, [projectId, projectConversations, globalConversations]);

  const [selection, setSelection] = useState<EntitySelection | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [isResolving, setIsResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  const resolveAgentConversationId = useCallback(
    async (agentId: string, agentName: string): Promise<string> => {
      const existing = findReusableConversation(scopedConversations, ConversationKind.AGENT, agentId);
      if (existing) return existing.id;

      const created = await create.mutateAsync({
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        targetId: agentId,
        targetName: agentName,
        title: agentName || uiText('components.agent.354b2d'),
        ...(projectId ? { projectId } : {}),
      });
      return created.id;
    },
    [scopedConversations, create, projectId],
  );

  const startChat = useCallback(
    (agent: AgentResponse) => {
      const id = responseText(agent.id);
      const name = responseText(agent.name);
      setSelection({ type: 'agent', id, name });
      setActiveConversationId(null);
      setResolveError(null);
      setIsResolving(true);
      resolveAgentConversationId(id, name)
        .then((conversationId) => setActiveConversationId(conversationId))
        .catch((err: unknown) => {
          setResolveError(err instanceof Error ? err.message : uiText('code.could.not.prepare.the.conversation.e5574b'));
        })
        .finally(() => setIsResolving(false));
    },
    [resolveAgentConversationId],
  );

  const openConversation = useCallback((conversation: Pick<ConversationListItemResponse, 'id' | 'kind' | 'targetId' | 'targetName' | 'title'>) => {
    if (conversation.kind !== ConversationKind.AGENT || !conversation.targetId) {
      setResolveError(uiText('code.this.conversation.is.not.linked.to.an.agent.93224a'));
      return;
    }
    setSelection({ type: 'agent', id: conversation.targetId, name: conversation.targetName ?? conversation.title ?? uiText('components.agent.354b2d') });
    setActiveConversationId(conversation.id);
    setResolveError(null);
    setIsResolving(false);
  }, []);

  const startTask = useCallback((agency: AgencyResponse) => {
    setSelection({ type: 'agency', id: responseText(agency.id), name: responseText(agency.name) });
    setActiveConversationId(null);
    setResolveError(null);
  }, []);

  return { selection, activeConversationId, isResolving, resolveError, startChat, openConversation, startTask };
}
