import { type CSSProperties, type MouseEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { SideChatPane, SideChatPaneLoading } from '@/client/lilka/features/chat/components/SideChatsDrawer/SideChatPane';
import { useSideChats } from '@/client/lilka/features/chat/hooks/useSideChats';
import {
  publishSideChatTargets,
  registerSideChatCreateHandler,
  registerSideChatOpenTabHandler,
} from '@/client/lilka/features/chat/sideChatTargets';
import { EDITOR_TAB_WIDTH } from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabMetrics';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { UUID } from '@/server/shared/types/uuid';

const panelStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const tabsBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'stretch',
  background: 'var(--lk-bg-2)',
  borderBottom: '1px solid var(--lk-border)',
  minHeight: 35,
  minWidth: 0,
};

const tabsBarScrollStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  alignItems: 'stretch',
  overflowX: 'auto',
  overflowY: 'hidden',
  scrollbarWidth: 'none',
};

const newButtonWrapStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  padding: '0 6px',
  borderLeft: '1px solid var(--lk-border)',
  flexShrink: 0,
};

export interface SideChatsPanelProps {
  /** The parent chat these side chats run in parallel with. */
  parentConversationId: string;
  /** Agent inherited by side chats (the parent's agent). */
  parentAgentId?: string | null;
  /** Workspace path shared with the parent. */
  workspaceCwd?: string | null;
  visible: boolean;
  onError?: (message: string) => void;
  onInfo?: (message: string) => void;
}

/**
 * SideChatsPanel — an auxiliary side-panel view (mirroring ReviewTerminalPanel)
 * that hosts N side chats (child conversations of the active conversation) as
 * tabs, one visible at a time. Each open tab mounts its own chat pane so
 * generation keeps running in parallel on the server even when a tab is hidden.
 */
export function SideChatsPanel({ parentConversationId, parentAgentId, workspaceCwd, visible, onError, onInfo }: SideChatsPanelProps) {
  const { children, openTabIds, activeTabId, createSideChat, openTab, closeTab, isLoading, isCreating } = useSideChats(parentConversationId);
  const childById = new Map<string, (typeof children)[number]>(children.map((child) => [String(child.id), child]));
  const hasTabs = openTabIds.length > 0;

  // Auto-create the first side chat once per parent when the panel is revealed
  // empty. A ref guard prevents the effect from firing repeatedly while the
  // create request is in flight (which caused the empty/loading flicker).
  const autoCreateGuardRef = useRef<string | null>(null);
  useEffect(() => {
    if (!visible || isLoading || isCreating) return;
    if (children.length > 0 || openTabIds.length > 0) return;
    if (autoCreateGuardRef.current === parentConversationId) return;
    autoCreateGuardRef.current = parentConversationId;
    void createSideChat();
  }, [visible, isLoading, isCreating, children.length, openTabIds.length, parentConversationId, createSideChat]);

  // Keep the empty view stable while the first side chat is loading or being
  // created, so it does not flicker between the loading text and the create CTA.
  const isPreparingFirst = isLoading || isCreating || (visible && children.length === 0 && autoCreateGuardRef.current === parentConversationId);

  const openTabIdsKey = openTabIds.join(',');

  // Publish only open side-chat tabs so closed tabs are not offered as targets.
  // Drive the list from openTabIds (not children ∩ openTabIds) so tabs stay visible
  // in the picker while the side-children query is catching up after create.
  useEffect(() => {
    const childById = new Map(children.map((child) => [String(child.id), child]));
    publishSideChatTargets(
      parentConversationId,
      openTabIds.map((tabId) => ({
        id: tabId,
        title: childById.get(tabId)?.title ?? uiText('sideChats.title'),
      })),
    );
  }, [parentConversationId, children, openTabIdsKey]);

  useEffect(() => () => publishSideChatTargets(null, []), []);

  useEffect(() => {
    registerSideChatCreateHandler(async (parent) => {
      if (parent !== parentConversationId) return null;
      return createSideChat();
    });
    registerSideChatOpenTabHandler(async (parent, childId) => {
      if (parent !== parentConversationId) return;
      openTab(childId);
    });
    return () => {
      registerSideChatCreateHandler(null);
      registerSideChatOpenTabHandler(null);
    };
  }, [parentConversationId, createSideChat, openTab]);

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>, tabId: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openTab(tabId);
    }
  };

  const handleCloseTab = (event: MouseEvent, tabId: string) => {
    event.stopPropagation();
    closeTab(tabId);
  };

  return (
    <div style={{ ...panelStyle, display: visible ? 'flex' : 'none' }} data-work-surface="sidechats" aria-hidden={!visible}>
      <div style={tabsBarStyle} role="tablist" aria-label={uiText('sideChats.title')}>
        <div style={tabsBarScrollStyle}>
          {openTabIds.map((tabId) => {
            const child = childById.get(tabId);
            const selected = tabId === activeTabId;
            return (
              <div
                key={tabId}
                role="tab"
                aria-selected={selected}
                tabIndex={visible ? 0 : -1}
                title={child?.title ?? uiText('sideChats.title')}
                onClick={() => openTab(tabId)}
                onKeyDown={(event) => handleTabKeyDown(event, tabId)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '0 10px',
                  width: EDITOR_TAB_WIDTH,
                  minWidth: EDITOR_TAB_WIDTH,
                  maxWidth: EDITOR_TAB_WIDTH,
                  height: 35,
                  marginBottom: -1,
                  boxSizing: 'border-box',
                  flexShrink: 0,
                  background: selected ? 'var(--lk-bg)' : 'transparent',
                  borderRight: '1px solid var(--lk-border)',
                  borderTop: `2px solid ${selected ? 'var(--lk-accent)' : 'transparent'}`,
                  // The active tab covers the bar's bottom border so it merges
                  // seamlessly with the content area below (no seam/double line).
                  borderBottom: `1px solid ${selected ? 'var(--lk-bg)' : 'transparent'}`,
                  color: selected ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  fontSize: 11.5,
                  fontWeight: selected ? 600 : 400,
                  cursor: 'pointer',
                  userSelect: 'none',
                  outline: 'none',
                  overflow: 'hidden',
                }}
              >
                <Icon name="Chat" size="sm" style={{ width: 12, height: 12, flexShrink: 0, color: selected ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {child?.title ?? uiText('sideChats.title')}
                </span>
                <button
                  type="button"
                  aria-label={uiText('sideChats.close.tab.aria')}
                  onClick={(event) => handleCloseTab(event, tabId)}
                  style={{
                    marginLeft: 2,
                    display: 'grid',
                    placeItems: 'center',
                    width: 14,
                    height: 14,
                    border: 0,
                    background: 'transparent',
                    color: 'var(--lk-fg-4)',
                    cursor: 'pointer',
                    borderRadius: 3,
                    flexShrink: 0,
                  }}
                >
                  <Icon name="X" size="sm" style={{ width: 10, height: 10 }} />
                </button>
              </div>
            );
          })}
        </div>
        <div style={newButtonWrapStyle}>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            leftIcon={<Icon name="Plus" size="sm" />}
            onClick={() => void createSideChat()}
            disabled={isCreating}
            aria-label={uiText('sideChats.new.aria')}
            title={uiText('sideChats.new')}
          />
        </div>
      </div>

      {!hasTabs ? (
        isPreparingFirst ? (
          // Show a pane-like shell immediately so the side chat "opens" without
          // waiting for the create round-trip; it is replaced by the real pane
          // the moment the conversation id resolves (cache-primed, near-instant).
          <SideChatStartingShell />
        ) : (
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              padding: 24,
              textAlign: 'center',
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 13 }}>{uiText('sideChats.empty.title')}</div>
            <div style={{ color: 'var(--lk-text-muted)', fontSize: 12, maxWidth: 360 }}>{uiText('sideChats.empty.description')}</div>
            <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => void createSideChat()} disabled={isCreating}>
              {uiText('sideChats.new')}
            </Button>
          </div>
        )
      ) : (
        <div style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex' }}>
          {openTabIds.map((tabId) => (
            <SideChatTabContent
              key={tabId}
              conversationId={tabId}
              active={visible && tabId === activeTabId}
              agentId={parentAgentId}
              workspaceCwd={workspaceCwd}
              onError={onError}
              onInfo={onInfo}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Instant, pane-shaped placeholder shown while the first side chat is being
 * created. Mirrors the pane layout (empty message area + a disabled composer
 * row) so the panel "opens" immediately instead of showing a spinner. */
function SideChatStartingShell() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0 }}>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: 'var(--lk-text-muted)', fontSize: 12 }}>{uiText('sideChats.starting')}</span>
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

interface SideChatTabContentProps {
  conversationId: string;
  active: boolean;
  agentId?: string | null;
  workspaceCwd?: string | null;
  onError?: (message: string) => void;
  onInfo?: (message: string) => void;
}

/** Resolves the child conversation aggregate and renders its pane. */
function SideChatTabContent({ conversationId, active, agentId, workspaceCwd, onError, onInfo }: SideChatTabContentProps) {
  const query = trpc.conversationRouter.queryConversationById.useQuery({ id: conversationId as UUID });
  const conversation = query.data as unknown as ConversationResponse | undefined;

  if (!conversation) {
    return active ? <SideChatPaneLoading /> : null;
  }

  const resolvedAgentId = agentId ?? (typeof conversation.targetId === 'string' ? conversation.targetId : null);
  return <SideChatPane conversation={conversation} agentId={resolvedAgentId} workspaceCwd={workspaceCwd} active={active} onError={onError} onInfo={onInfo} />;
}
