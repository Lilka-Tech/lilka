import { type CSSProperties, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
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
export function ThreadAccessPanel({ conversationId, onSelectParent }: { conversationId: string; onSelectParent: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const utils = trpc.useUtils();
  const openWorkPanel = useOpenWorkPanel();
  const children = trpc.conversationRouter.querySideChildren.useQuery({ parentConversationId: conversationId as UUID }, { enabled: expanded });
  return (
    <>
      <button
        type="button"
        className="lk-thread-children-toggle"
        aria-label={t('sideChats.title')}
        aria-expanded={expanded}
        aria-controls={`thread-children-${conversationId}`}
        onClick={() => setExpanded((value) => !value)}
      >
        <Icon name={expanded ? 'Chev' : 'ChevR'} size="sm" />
      </button>
      {expanded ? (
        <div id={`thread-children-${conversationId}`} className="lk-thread-children">
          {children.isLoading ? <p role="status">{t('ui.loading.efa64f')}</p> : null}
          {(children.data ?? []).map((child) => (
            <button
              key={child.id}
              type="button"
              style={buttonStyle}
              title={child.title}
              onClick={() => {
                onSelectParent();
                openWorkPanel('sidechats');
                void openSideChat(conversationId, child.id);
              }}
            >
              <Icon name="Chat" size="sm" />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{child.title}</span>
            </button>
          ))}
          {children.error ? <p role="alert">{children.error.message}</p> : null}
          <button
            type="button"
            style={buttonStyle}
            onClick={() => {
              onSelectParent();
              openWorkPanel('sidechats');
              void requestNewSideChat(conversationId).then(() =>
                utils.conversationRouter.querySideChildren.invalidate({ parentConversationId: conversationId as UUID }),
              );
            }}
          >
            <Icon name="Plus" size="sm" />
            <span>{t('work.newSideChat')}</span>
          </button>
        </div>
      ) : null}
    </>
  );
}
