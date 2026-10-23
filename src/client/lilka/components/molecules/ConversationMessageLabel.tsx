import { Link, useInRouterContext } from 'react-router-dom';
import { projectWorkConversationPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { t as uiText } from '@/client/lilka/i18n';

/** Keep the name navigable without reloading the application or losing active runs. */
export function ConversationMessageLabel({
  direction,
  conversationId,
  title,
  projectId,
}: {
  direction: 'incoming' | 'outgoing';
  conversationId: string;
  title: string;
  projectId?: string | null;
}) {
  const inRouter = useInRouterContext();
  const href = projectId ? projectWorkConversationPath(projectId, conversationId) : `?conversation=${encodeURIComponent(conversationId)}`;
  const [before, after] = uiText(direction === 'incoming' ? 'chat.message.sentBy' : 'chat.message.sentTo', { name: '{name}' }).split('{name}');
  const name = title.trim() || conversationId;
  const style = { color: 'var(--lk-accent)', textDecoration: 'underline', textUnderlineOffset: 2, overflowWrap: 'anywhere' as const };

  return (
    <>
      {before}
      {inRouter ? (
        <Link to={href} style={style}>
          {name}
        </Link>
      ) : (
        <a href={href} style={style}>
          {name}
        </a>
      )}
      {after}
    </>
  );
}
