import { useParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './SharedConversationPage.module.css';

const shareTokenMinLength = 16;
const shareTokenMaxLength = 128;
export function SharedConversationPage() {
  const { token } = useParams<{ token: string }>();
  const rawToken = token?.trim() ?? '';
  const isTokenFormatValid = rawToken.length >= shareTokenMinLength && rawToken.length <= shareTokenMaxLength;

  if (!token) {
    return <Fallback title={uiText('chat.invalid.link.36f819')} message={uiText('components.missing.token.in.url.34a77e')} />;
  }
  if (!isTokenFormatValid) {
    return <Fallback title={uiText('chat.invalid.link.36f819')} message={uiText('chat.this.address.does.not.contain.a.valid.sharing.token.f7fba9')} />;
  }

  return (
    <main className={styles.root} aria-label={uiText('chat.shared.conversation.02b77e')}>
      <div className={styles.header}>
        <Icon name="Chat" size="md" />
        <div className={styles.headerText}>
          <Text as="h1" size={14} weight={600} tone="default" className={styles.title}>
            {uiText('chat.shared.conversation.02b77e')}
          </Text>
          <Text as="div" tone="muted" style={{ fontSize: 10 }}>
            token {rawToken.slice(0, 8)}...
          </Text>
        </div>
      </div>
      <div className={styles.content}>
        <div className={styles.contentInner}>
          <Text as="div" size={12} tone="muted">
            {uiText('chat.link.sharing.is.not.available.in.this.local.build.848173')}
          </Text>
          <Button variant="default" size="sm" onClick={() => window.history.back()}>
            {uiText('components.back.6da1db')}
          </Button>
        </div>
      </div>
    </main>
  );
}

function Fallback({ title, message }: { title: string; message: string }) {
  return (
    <main className={`${styles.root} ${styles.fallback}`} aria-label={title}>
      <Text as="h1" size={16} weight={600} tone="default" className={styles.title}>
        {title}
      </Text>
      <Text as="div" size={12} tone="muted" className={styles.fallbackMessage}>
        {message}
      </Text>
    </main>
  );
}
