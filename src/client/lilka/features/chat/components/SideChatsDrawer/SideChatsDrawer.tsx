import { type CSSProperties, useEffect, useRef } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { UUID } from '@/server/shared/types/uuid';
import { useSideChats } from '../../hooks/useSideChats';
import { SideChatPane, SideChatPaneLoading } from './SideChatPane';

export interface SideChatsDrawerProps {
  /** The parent chat these side chats derive from. */
  parentConversationId: string;
  /** Agent inherited by side chats (the parent's agent). */
  parentAgentId?: string | null;
  /** Workspace path shared with the parent. */
  workspaceCwd?: string | null;
  onClose: () => void;
  onError?: (message: string) => void;
  onInfo?: (message: string) => void;
}

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  justifyContent: 'flex-end',
  zIndex: 74,
  overflow: 'hidden',
};

const panelStyle: CSSProperties = {
  width: 'min(720px, calc(100vw - 16px))',
  maxWidth: '100vw',
  height: '100dvh',
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: 'var(--lk-sh-pop)',
  position: 'relative',
  zIndex: 1,
  minWidth: 0,
  outline: 'none',
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

/**
 * SideChatsDrawer — a right-side drawer that hosts N side chats (child
 * conversations) as tabs, one visible at a time. Each open tab mounts its own
 * chat pane so generation continues in parallel on the server even when a tab
 * is not the active one.
 */
export function SideChatsDrawer({ parentConversationId, parentAgentId, workspaceCwd, onClose, onError, onInfo }: SideChatsDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const { children, openTabIds, activeTabId, createSideChat, openTab, closeTab, isLoading, isCreating } = useSideChats(parentConversationId);

  const childById = new Map<string, (typeof children)[number]>(children.map((child) => [String(child.id), child]));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  const hasTabs = openTabIds.length > 0;

  return (
    <div style={backdropStyle}>
      <button type="button" aria-label={uiText('sideChats.close.aria')} onClick={onClose} style={backdropButtonStyle} />
      <div ref={panelRef} style={panelStyle} role="dialog" aria-modal="true" aria-label={uiText('sideChats.title')} tabIndex={-1}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--lk-border)', minWidth: 0 }}>
          <Icon name="Chat" size="sm" />
          <div style={{ fontWeight: 600, fontSize: 13 }}>{uiText('sideChats.title')}</div>
          <div style={{ flex: 1 }} />
          <Button
            variant="default"
            size="sm"
            leftIcon={<Icon name="Plus" size="sm" />}
            onClick={() => void createSideChat()}
            disabled={isCreating}
            aria-label={uiText('sideChats.new.aria')}
          >
            {uiText('sideChats.new')}
          </Button>
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label={uiText('sideChats.close.aria')} />
        </div>

        {hasTabs && (
          <div
            role="tablist"
            aria-label={uiText('sideChats.title')}
            style={{ display: 'flex', gap: 4, padding: '6px 10px', borderBottom: '1px solid var(--lk-border)', overflowX: 'auto', minWidth: 0 }}
          >
            {openTabIds.map((tabId) => {
              const child = childById.get(tabId);
              const isActive = tabId === activeTabId;
              return (
                <div
                  key={tabId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '4px 6px 4px 10px',
                    borderRadius: 8,
                    background: isActive ? 'var(--lk-surface-active)' : 'transparent',
                    border: `1px solid ${isActive ? 'var(--lk-border)' : 'transparent'}`,
                    maxWidth: 220,
                    minWidth: 0,
                  }}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => openTab(tabId)}
                    style={{
                      border: 0,
                      background: 'transparent',
                      cursor: 'pointer',
                      fontSize: 12,
                      fontWeight: isActive ? 600 : 400,
                      color: 'inherit',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      maxWidth: 170,
                      padding: 0,
                    }}
                  >
                    {child?.title ?? uiText('sideChats.title')}
                  </button>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    leftIcon={<Icon name="X" size="sm" />}
                    onClick={() => closeTab(tabId)}
                    aria-label={uiText('sideChats.close.tab.aria')}
                  />
                </div>
              );
            })}
          </div>
        )}

        {!hasTabs ? (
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
            {isLoading ? (
              <span style={{ color: 'var(--lk-text-muted)', fontSize: 12 }}>{uiText('sideChats.loading')}</span>
            ) : (
              <>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{uiText('sideChats.empty.title')}</div>
                <div style={{ color: 'var(--lk-text-muted)', fontSize: 12, maxWidth: 360 }}>{uiText('sideChats.empty.description')}</div>
                <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => void createSideChat()} disabled={isCreating}>
                  {uiText('sideChats.new')}
                </Button>
              </>
            )}
          </div>
        ) : (
          openTabIds.map((tabId) => (
            <SideChatTabContent
              key={tabId}
              conversationId={tabId}
              active={tabId === activeTabId}
              agentId={parentAgentId}
              workspaceCwd={workspaceCwd}
              onError={onError}
              onInfo={onInfo}
            />
          ))
        )}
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

  // Prefer the parent's agent; fall back to the child's own targetId.
  const resolvedAgentId = agentId ?? (typeof conversation.targetId === 'string' ? conversation.targetId : null);

  return <SideChatPane conversation={conversation} agentId={resolvedAgentId} workspaceCwd={workspaceCwd} active={active} onError={onError} onInfo={onInfo} />;
}
