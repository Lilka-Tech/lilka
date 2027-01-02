import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { Text } from '@/client/lilka/components/ui/text';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { projectWorkspacePath } from '@/client/lilka/lib/projectWorkspaceStorage';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessEntityGridStyle, harnessEntityItemStyle } from '../../harnessUiShared';
import type { ProjectWorkspaceTab } from '../../types';
import styles from '../HarnessEditorial.module.css';

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return uiText('logs.date.unavailable.81f86d');
  return new Intl.DateTimeFormat(UI_LOCALE, { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function surfaceLabel(surface?: string | null): string {
  if (surface === ConversationSurface.CODE || surface === ConversationSurface.COWORK) return 'Work';
  return 'Chat';
}

function surfaceTab(_surface?: string | null): ProjectWorkspaceTab {
  return 'work';
}

export function HarnessConversationsContent() {
  const navigate = useNavigate();
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const { conversations } = useProjectConversations(projectId);

  const openConversation = useCallback(
    (conversation: ConversationListItemResponse) => {
      if (!projectId) return;
      const tab = surfaceTab(conversation.surface);
      navigate(`${projectWorkspacePath(projectId, tab)}?conversation=${conversation.id}`);
    },
    [navigate, projectId],
  );

  if (conversations.length === 0) {
    return (
      <EmptyState
        icon="Chat"
        title={uiText('projects.no.conversations.in.this.project.a825fb')}
        description={uiText('projects.start.a.conversation.in.work.with.a.linked.agent.a923b1')}
        density="panel"
        role="note"
        actions={[{ label: uiText('projects.open.work.9312b8'), variant: 'primary', onClick: () => navigate(projectWorkspacePath(projectId, 'work')) }]}
      />
    );
  }

  return (
    <div style={harnessEntityGridStyle}>
      {conversations.map((conversation) => (
        <button
          key={conversation.id}
          type="button"
          onClick={() => openConversation(conversation)}
          className={styles.entityRow}
          style={{ ...harnessEntityItemStyle, cursor: 'pointer', textAlign: 'left', width: '100%' }}
        >
          <Icon name={conversation.kind === ConversationKind.AGENCY ? 'Agency' : 'Agents'} size="sm" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <Text as="div" size={13} weight={600} tone="default" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {conversation.title}
            </Text>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
              {surfaceLabel(conversation.surface)} · {formatDate(String(conversation.updatedAt))}
            </div>
          </div>
          {conversation.settled ? (
            <span
              data-settled-badge="true"
              style={{
                fontSize: 10,
                fontWeight: 600,
                padding: '2px 6px',
                borderRadius: 999,
                border: '1px solid var(--lk-border)',
                color: 'var(--lk-fg-3)',
                background: 'var(--lk-bg-2)',
                flexShrink: 0,
              }}
            >
              {uiText('chat.settle.badge')}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
