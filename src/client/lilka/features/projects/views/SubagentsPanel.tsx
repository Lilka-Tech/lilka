import { type CSSProperties, useEffect, useState } from 'react';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { SubagentPane, SubagentPaneLoading } from '@/client/lilka/features/chat/components/SideChatsDrawer/SubagentPane';
import { useSideChats } from '@/client/lilka/features/chat/hooks/useSideChats';
import { useSubagentActivity } from '@/client/lilka/features/chat/hooks/useSubagentActivity';
import {
  publishSideChatTargets,
  registerSideChatCreateHandler,
  registerSideChatOpenTabHandler,
  unpublishSideChatTargets,
} from '@/client/lilka/features/chat/sideChatTargets';
import { useConversationSubagents } from '@/client/lilka/features/chat/subagentTargets';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { SubagentState } from '@/client/lilka/types';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { UUID } from '@/server/shared/types/uuid';
import { SubagentActivityView } from './SubagentActivityView';
import type { SubagentTabViewMode } from './SubagentTab';

const panelStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

export interface SubagentsPanelProps {
  /** The parent chat these subagents belong to. */
  parentConversationId: string;
  /** Agent inherited by subagents (the parent's agent). */
  parentAgentId?: string | null;
  /** Workspace path shared with the parent. */
  workspaceCwd?: string | null;
  visible: boolean;
  /** Return to the chat list (the right panel's conversations section). */
  onBack?: () => void;
  onError?: (message: string) => void;
  onInfo?: (message: string) => void;
}

/**
 * SubagentsPanel — the single auxiliary side-panel view that lists ALL child
 * conversations (subagents, active or idle) of the active conversation. Each
 * subagent opens a conversable pane ({@link SubagentPane}); a per-subagent
 * "show activity" toggle in the 3-dot menu swaps the pane for a live view of
 * what is sent to the model, tool calls, and the parent dialogue.
 *
 * Replaces the former split between the persisted "side chats" panel and the
 * ephemeral "subagent dialogue" panel: both are unified here.
 */
export function SubagentsPanel({ parentConversationId, parentAgentId, workspaceCwd, visible, onBack, onError, onInfo }: SubagentsPanelProps) {
  const { children, openTabIds, activeTabId, createSideChat, openTab, isCreating, isLoading, error } = useSideChats(parentConversationId);
  const childById = new Map<string, (typeof children)[number]>(children.map((child) => [String(child.id), child]));
  const liveSubagents = useConversationSubagents(parentConversationId);
  const activity = useSubagentActivity(openTabIds, visible ? activeTabId : null, visible);
  const [viewModes] = useState<Record<string, SubagentTabViewMode>>({});
  const hasTabs = openTabIds.length > 0;

  // Open a tab for every persisted child so the list reflects ALL subagents of
  // the active conversation, not just those previously opened. The underlying
  // tab/active state is still owned (and persisted) by useSideChats.
  const childIdsKey = children.map((child) => String(child.id)).join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: childIdsKey tracks the array by value.
  useEffect(() => {
    if (!visible) return;
    for (const child of children) {
      const id = String(child.id);
      if (!openTabIds.includes(id)) openTab(id);
    }
  }, [childIdsKey, visible, openTab]);

  const handleCreate = () => {
    void createSideChat().catch((cause) => onError?.(cause instanceof Error ? cause.message : String(cause)));
  };

  const targetsKey = children
    .map((child) => `${String(child.id)}:${child.title ?? ''}`)
    .concat(openTabIds)
    .join('\0');

  // Publish ALL child side chats of this parent even when the subagents panel
  // is hidden (e.g. while viewing Git Diff, Files, or Chat), so selection
  // comment modals always offer every existing side chat as a target.
  // biome-ignore lint/correctness/useExhaustiveDependencies: targetsKey tracks children and openTabIds by value.
  useEffect(() => {
    const published: Array<{ id: string; title: string }> = [];
    const seen = new Set<string>();
    for (const child of children) {
      const id = String(child.id);
      if (seen.has(id)) continue;
      seen.add(id);
      published.push({ id, title: child.title ?? uiText('subagents.title') });
    }
    for (const tabId of openTabIds) {
      if (seen.has(tabId)) continue;
      seen.add(tabId);
      published.push({ id: tabId, title: uiText('subagents.title') });
    }
    publishSideChatTargets(parentConversationId, published, { visible });
  }, [parentConversationId, targetsKey, visible]);

  useEffect(() => {
    return () => {
      unpublishSideChatTargets(parentConversationId);
    };
  }, [parentConversationId]);

  // Keep create/open handlers active whenever mounted for this parent (even
  // when hidden) so routing a comment to an existing or new side chat works
  // immediately without having to open the Subagents view first.
  useEffect(() => {
    const unregisterCreate = registerSideChatCreateHandler(async (parent) => {
      if (parent !== parentConversationId) return null;
      return createSideChat();
    }, parentConversationId);
    const unregisterOpen = registerSideChatOpenTabHandler(async (parent, childId) => {
      if (parent !== parentConversationId) return;
      openTab(childId);
    }, parentConversationId);
    return () => {
      unregisterCreate();
      unregisterOpen();
    };
  }, [parentConversationId, createSideChat, openTab]);

  return (
    <div style={{ ...panelStyle, display: visible ? 'flex' : 'none' }} data-work-surface="subagents" aria-hidden={!visible}>
      {error ? (
        <div role="alert" className="px-3 py-2 text-sm text-err">
          {error.message}
          <button type="button" className="ml-2 underline" disabled={isCreating} onClick={handleCreate}>
            {uiText('subagents.retry')}
          </button>
        </div>
      ) : null}
      {!hasTabs ? (
        <SubagentStartingShell failed={Boolean(error)} starting={isLoading || isCreating} onCreate={handleCreate} />
      ) : (
        <div style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex' }}>
          {openTabIds.map((tabId) => (
            <SubagentTabContent
              key={tabId}
              conversationId={tabId}
              active={visible && tabId === activeTabId}
              viewMode={viewModes[tabId] ?? 'conversation'}
              liveSubagent={liveSubagents.get(tabId)}
              agentId={parentAgentId}
              workspaceCwd={workspaceCwd}
              onBack={onBack}
              siblings={openTabIds.map((id) => ({
                id,
                title: childById.get(id)?.title ?? uiText('subagents.title'),
                generating: activity.generatingIds.has(id),
                unread: activity.unreadIds.has(id),
                isSubagent: Boolean(childById.get(id)?.isSubagent || liveSubagents.has(id)),
                userControlled: Boolean(childById.get(id)?.userControlled),
              }))}
              activeId={activeTabId}
              onSelectSibling={openTab}
              onCreateSibling={handleCreate}
              creatingSibling={isCreating}
              onError={onError}
              onInfo={onInfo}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Instant, pane-shaped placeholder shown while the first subagent is created. */
function SubagentStartingShell({ failed, starting, onCreate }: { failed: boolean; starting: boolean; onCreate: () => void }) {
  return (
    <Stack style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
      <Inline align="center" justify="center" style={{ flex: 1, minHeight: 0 }}>
        {!failed && starting ? (
          <span role="status" style={{ color: 'var(--lk-text-muted)', fontSize: 12 }}>
            {uiText('subagents.starting')}
          </span>
        ) : !failed ? (
          <button type="button" onClick={onCreate}>
            {uiText('subagents.new')}
          </button>
        ) : null}
      </Inline>
      <div style={{ padding: '10px 12px', borderTop: '1px solid var(--lk-border)' }}>
        <Panel
          as="div"
          aria-hidden
          radius={10}
          tone="muted"
          style={{
            display: 'flex',
            alignItems: 'center',
            height: 40,
            padding: '0 12px',
            color: 'var(--lk-fg-4)',
            fontSize: 13,
          }}
        >
          {uiText('sideChats.composer.placeholder')}
        </Panel>
      </div>
    </Stack>
  );
}

export interface SubagentSibling {
  id: string;
  title: string;
  generating: boolean;
  unread: boolean;
  isSubagent?: boolean;
  userControlled?: boolean;
}

interface SubagentTabContentProps {
  conversationId: string;
  active: boolean;
  viewMode: SubagentTabViewMode;
  liveSubagent: SubagentState | undefined;
  agentId?: string | null;
  workspaceCwd?: string | null;
  onBack?: () => void;
  /** Other subagents/side chats of the same parent, for the top-bar switcher. */
  siblings?: SubagentSibling[];
  activeId?: string | null;
  onSelectSibling?: (id: string) => void;
  onCreateSibling?: () => void;
  creatingSibling?: boolean;
  onError?: (message: string) => void;
  onInfo?: (message: string) => void;
}

/** Resolves the child conversation aggregate and renders either its conversable
 * pane or (when toggled) the live subagent activity view. */
function SubagentTabContent({
  conversationId,
  active,
  viewMode,
  liveSubagent,
  agentId,
  workspaceCwd,
  onBack,
  siblings,
  activeId,
  onSelectSibling,
  onCreateSibling,
  creatingSibling,
  onError,
  onInfo,
}: SubagentTabContentProps) {
  const query = trpc.conversationRouter.queryConversationById.useQuery({ id: conversationId as UUID });
  const conversation = query.data as unknown as ConversationResponse | undefined;

  if (viewMode === 'activity') {
    return (
      <div style={{ display: active ? 'flex' : 'none', flex: 1, minHeight: 0, minWidth: 0, flexDirection: 'column' }}>
        <SubagentActivityView subagent={liveSubagent} />
      </div>
    );
  }

  if (!conversation) {
    if (active && query.error)
      return (
        <div role="alert">
          {query.error.message}
          <button type="button" onClick={() => void query.refetch()}>
            {uiText('subagents.retry')}
          </button>
        </div>
      );
    return active ? <SubagentPaneLoading /> : null;
  }

  const resolvedAgentId = agentId ?? (typeof conversation.targetId === 'string' ? conversation.targetId : null);
  // A live subagent or persisted agent-delegated subagent owns its own isolated context;
  // user-created side chats keep the editable "Main chat context" toggle before the first message.
  const isSubagent = Boolean(conversation.isSubagent || liveSubagent);
  const editableContext = !isSubagent;
  return (
    <SubagentPane
      conversation={conversation}
      agentId={resolvedAgentId}
      workspaceCwd={workspaceCwd}
      active={active}
      onBack={onBack}
      editableContext={editableContext}
      isSubagent={isSubagent}
      siblings={siblings}
      activeId={activeId}
      onSelectSibling={onSelectSibling}
      onCreateSibling={onCreateSibling}
      creatingSibling={creatingSibling}
      onError={onError}
      onInfo={onInfo}
    />
  );
}
