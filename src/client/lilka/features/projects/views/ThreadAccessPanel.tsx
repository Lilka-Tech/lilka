import { type CSSProperties, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { openSideChat, requestNewSideChat } from '@/client/lilka/features/chat/sideChatTargets';
import { t } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { UUID } from '@/server/shared/types/uuid';
import { useOpenWorkPanel } from './workAuxiliaryNavigation';

const buttonStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '7px 8px',
  background: 'transparent',
  border: 0,
  color: 'var(--lk-fg-2)',
  borderRadius: 6,
  textAlign: 'left',
  cursor: 'pointer',
  font: 'inherit',
  fontSize: 12,
};

const subagentPillStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '1px 6px',
  borderRadius: 999,
  border: '1px solid color-mix(in oklab, var(--lk-info) 38%, var(--lk-border))',
  background: 'var(--lk-info-soft)',
  color: 'var(--lk-info)',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 10,
  fontWeight: 600,
  lineHeight: 1.4,
  whiteSpace: 'nowrap',
  flexShrink: 0,
};

const userControlledPillStyle: CSSProperties = {
  ...subagentPillStyle,
  border: '1px solid color-mix(in oklab, var(--lk-ok) 38%, var(--lk-border))',
  background: 'color-mix(in oklab, var(--lk-ok) 12%, transparent)',
  color: 'var(--lk-ok)',
};
const MAX_THREAD_DEPTH = 8;
type ThreadAccessProps = {
  conversationId: string;
  onSelectParent?: () => void;
  onSelectConversation?: (id: string) => void;
};

export function ThreadAccessPanel(props: ThreadAccessProps) {
  return <ThreadBranch {...props} depth={0} ancestors={[]} />;
}

function ThreadBranch({
  conversationId,
  onSelectParent,
  onSelectConversation,
  label,
  isSubagent = false,
  userControlled = false,
  onSelectSelf,
  depth,
  ancestors,
}: ThreadAccessProps & {
  label?: string;
  isSubagent?: boolean;
  userControlled?: boolean;
  onSelectSelf?: () => void;
  depth: number;
  ancestors: string[];
}) {
  const [expanded, setExpanded] = useState(false);
  const utils = trpc.useUtils();
  const openWorkPanel = useOpenWorkPanel();
  const canExpand = depth < MAX_THREAD_DEPTH;
  const children = trpc.conversationRouter.querySideChildren.useQuery(
    { parentConversationId: conversationId as UUID },
    { enabled: expanded && canExpand, refetchInterval: expanded && canExpand ? 2_000 : false },
  );
  const path = [...ancestors, conversationId];
  const childRows = [...new Map((children.data ?? []).map((child) => [child.id, child])).values()].filter((child) => !path.includes(child.id));
  const selectOwner = () => {
    if (onSelectConversation) onSelectConversation(conversationId);
    else onSelectParent?.();
  };
  const toggle = canExpand ? (
    <button
      type="button"
      className="lk-thread-children-toggle"
      style={label ? { position: 'static', flexShrink: 0 } : undefined}
      aria-label={label ? `${t('sideChats.title')}: ${label}` : t('sideChats.title')}
      aria-expanded={expanded}
      aria-controls={`thread-children-${conversationId}`}
      onClick={() => setExpanded((value) => !value)}
    >
      <Icon name={expanded ? 'Chev' : 'ChevR'} size="sm" />
    </button>
  ) : null;
  return (
    <>
      {label ? (
        <Inline align="center" style={{ minWidth: 0 }}>
          <button
            type="button"
            style={{ ...buttonStyle, flex: 1, minWidth: 0 }}
            title={isSubagent ? `${label} — ${userControlled ? t('subagents.userControlledBadge') : t('subagents.delegatedBanner')}` : label}
            data-child-kind={isSubagent ? 'subagent' : 'sidechat'}
            onClick={onSelectSelf}
          >
            <Icon name={isSubagent ? 'Agents' : 'Chat'} size="sm" />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
            {isSubagent ? (
              <span style={userControlled ? userControlledPillStyle : subagentPillStyle} data-testid="thread-subagent-badge">
                {t('subagents.badge')}
              </span>
            ) : null}
          </button>
          {toggle}
        </Inline>
      ) : (
        toggle
      )}
      {expanded && canExpand ? (
        <div id={`thread-children-${conversationId}`} className="lk-thread-children" data-parent-conversation={conversationId}>
          {depth === 0 ? (
            <button
              type="button"
              style={buttonStyle}
              onClick={() => {
                selectOwner();
                openWorkPanel('subagents');
                void requestNewSideChat(conversationId).then(() =>
                  utils.conversationRouter.querySideChildren.invalidate({ parentConversationId: conversationId as UUID }),
                );
              }}
            >
              <Icon name="Plus" size="sm" />
              <span>{t('work.newSideChat')}</span>
            </button>
          ) : null}
          {children.isLoading ? <p role="status">{t('ui.loading.efa64f')}</p> : null}
          {childRows.map((child) => (
            <div key={child.id} data-thread-conversation={child.id}>
              <ThreadBranch
                conversationId={child.id}
                label={child.title}
                isSubagent={Boolean(child.isSubagent)}
                userControlled={Boolean(child.userControlled)}
                onSelectParent={onSelectParent}
                onSelectConversation={onSelectConversation}
                depth={depth + 1}
                ancestors={path}
                onSelectSelf={() => {
                  selectOwner();
                  openWorkPanel('subagents');
                  void openSideChat(conversationId, child.id);
                }}
              />
            </div>
          ))}
          {children.error ? <p role="alert">{children.error.message}</p> : null}
        </div>
      ) : null}
    </>
  );
}
