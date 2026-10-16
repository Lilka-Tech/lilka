import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { SubagentPane, SubagentPaneLoading } from '@/client/lilka/features/chat/components/SideChatsDrawer/SubagentPane';
import { useSideChats } from '@/client/lilka/features/chat/hooks/useSideChats';
import { useSubagentActivity } from '@/client/lilka/features/chat/hooks/useSubagentActivity';
import {
  getActiveParentConversationId,
  publishSideChatTargets,
  registerSideChatCreateHandler,
  registerSideChatOpenTabHandler,
} from '@/client/lilka/features/chat/sideChatTargets';
import { useConversationSubagents } from '@/client/lilka/features/chat/subagentTargets';
import { editorTabAddButtonStyleFor } from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabStyles';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { SubagentState } from '@/client/lilka/types';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { UUID } from '@/server/shared/types/uuid';
import { SubagentActivityView } from './SubagentActivityView';
import { SubagentTab, type SubagentTabAction, type SubagentTabViewMode } from './SubagentTab';
import { useWorkPanelTabBarDock, WorkPanelTabBarPortal } from './WorkPanelTabBarPortal';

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
  const { children, openTabIds, activeTabId, createSideChat, openTab, closeTab, isCreating, isLoading, error } = useSideChats(parentConversationId);
  const childById = new Map<string, (typeof children)[number]>(children.map((child) => [String(child.id), child]));
  const liveSubagents = useConversationSubagents(parentConversationId);
  const activity = useSubagentActivity(openTabIds, visible ? activeTabId : null, visible);
  const [viewModes, setViewModes] = useState<Record<string, SubagentTabViewMode>>({});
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

  const initialOpeningRef = useRef<string | null>(null);
  useEffect(() => {
    if (!visible) {
      initialOpeningRef.current = null;
      return;
    }
    if (isLoading || isCreating || error || hasTabs || children.length > 0 || initialOpeningRef.current === parentConversationId) return;
    initialOpeningRef.current = parentConversationId;
    void createSideChat().catch((cause) => onError?.(cause instanceof Error ? cause.message : String(cause)));
  }, [createSideChat, error, hasTabs, isCreating, isLoading, onError, parentConversationId, visible, children.length]);

  const handleCreate = () => {
    void createSideChat().catch((cause) => onError?.(cause instanceof Error ? cause.message : String(cause)));
  };

  const openTabIdsKey = openTabIds.join(',');

  // Publish only open subagent tabs so closed tabs are not offered as targets.
  // biome-ignore lint/correctness/useExhaustiveDependencies: openTabIdsKey tracks the unstable array by value.
  useEffect(() => {
    if (!visible) return;
    const byId = new Map(children.map((child) => [String(child.id), child]));
    publishSideChatTargets(
      parentConversationId,
      openTabIds.map((tabId) => ({ id: tabId, title: byId.get(tabId)?.title ?? uiText('subagents.title') })),
    );
    return () => {
      if (getActiveParentConversationId() === parentConversationId) publishSideChatTargets(null, []);
    };
  }, [parentConversationId, children, openTabIdsKey, visible]);

  useEffect(() => {
    if (!visible) return;
    const unregisterCreate = registerSideChatCreateHandler(async (parent) => {
      if (parent !== parentConversationId) return null;
      return createSideChat();
    });
    const unregisterOpen = registerSideChatOpenTabHandler(async (parent, childId) => {
      if (parent !== parentConversationId) return;
      openTab(childId);
    });
    return () => {
      unregisterCreate();
      unregisterOpen();
    };
  }, [parentConversationId, createSideChat, openTab, visible]);

  const handleTabAction = (id: string, action: SubagentTabAction) => {
    if (action === 'close') {
      closeTab(id);
      return;
    }
    setViewModes((current) => ({ ...current, [id]: action === 'show-activity' ? 'activity' : 'conversation' }));
    openTab(id);
  };

  const { docked: tabsDocked } = useWorkPanelTabBarDock('subagents', visible);

  return (
    <div style={{ ...panelStyle, display: visible ? 'flex' : 'none' }} data-work-surface="subagents" aria-hidden={!visible}>
      <WorkPanelTabBarPortal dockView="subagents" dockActive={visible} ariaLabel={uiText('subagents.title')}>
        {openTabIds.map((tabId) => (
          <SubagentTab
            key={tabId}
            id={tabId}
            title={childById.get(tabId)?.title ?? uiText('subagents.title')}
            selected={tabId === activeTabId}
            docked={tabsDocked}
            tabIndex={visible ? 0 : -1}
            generating={activity.generatingIds.has(tabId)}
            unread={activity.unreadIds.has(tabId)}
            viewMode={viewModes[tabId] ?? 'conversation'}
            onSelect={openTab}
            onAction={handleTabAction}
          />
        ))}
        <button
          type="button"
          onClick={handleCreate}
          disabled={isCreating}
          aria-label={uiText('subagents.new.aria')}
          title={uiText('subagents.new')}
          style={editorTabAddButtonStyleFor(tabsDocked)}
        >
          <Icon name="Plus" size="sm" style={{ width: 14, height: 14 }} />
        </button>
      </WorkPanelTabBarPortal>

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
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0 }}>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {!failed && starting ? (
          <span role="status" style={{ color: 'var(--lk-text-muted)', fontSize: 12 }}>
            {uiText('subagents.starting')}
          </span>
        ) : !failed ? (
          <button type="button" onClick={onCreate}>
            {uiText('subagents.new')}
          </button>
        ) : null}
      </div>
      <div style={{ padding: '10px 12px', borderTop: '1px solid var(--lk-border)' }}>
        <div
          aria-hidden
          style={{
            display: 'flex',
            alignItems: 'center',
            height: 40,
            padding: '0 12px',
            borderRadius: 10,
            border: '1px solid var(--lk-border)',
            background: 'var(--lk-bg-2)',
            color: 'var(--lk-fg-4)',
            fontSize: 13,
          }}
        >
          {uiText('sideChats.composer.placeholder')}
        </div>
      </div>
    </div>
  );
}

interface SubagentTabContentProps {
  conversationId: string;
  active: boolean;
  viewMode: SubagentTabViewMode;
  liveSubagent: SubagentState | undefined;
  agentId?: string | null;
  workspaceCwd?: string | null;
  onBack?: () => void;
  onError?: (message: string) => void;
  onInfo?: (message: string) => void;
}

/** Resolves the child conversation aggregate and renders either its conversable
 * pane or (when toggled) the live subagent activity view. */
function SubagentTabContent({ conversationId, active, viewMode, liveSubagent, agentId, workspaceCwd, onBack, onError, onInfo }: SubagentTabContentProps) {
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
  // A live subagent entry means this child is driven by the agent (spawned/messaged
  // by it), so its context is owned by the agent and the user must not edit it.
  const editableContext = !liveSubagent;
  return (
    <SubagentPane
      conversation={conversation}
      agentId={resolvedAgentId}
      workspaceCwd={workspaceCwd}
      active={active}
      onBack={onBack}
      editableContext={editableContext}
      onError={onError}
      onInfo={onInfo}
    />
  );
}
