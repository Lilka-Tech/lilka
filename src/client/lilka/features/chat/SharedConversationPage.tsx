import type { CSSProperties } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '10px 20px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
};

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
    <main style={rootStyle} aria-label={uiText('chat.shared.conversation.02b77e')}>
      <div style={headerStyle}>
        <Icon name="Chat" size="md" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ fontSize: 14, fontWeight: 600, color: 'var(--lk-fg)', margin: 0 }}>{uiText('chat.shared.conversation.02b77e')}</h1>
          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>token {rawToken.slice(0, 8)}...</div>
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '32px 20px', display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 22 }}>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('chat.link.sharing.is.not.available.in.this.local.build.848173')}</div>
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
    <main style={{ ...rootStyle, alignItems: 'center', justifyContent: 'center', padding: 40, textAlign: 'center' }} aria-label={title}>
      <h1 style={{ fontSize: 16, fontWeight: 600, color: 'var(--lk-fg)', margin: 0 }}>{title}</h1>
      <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 6 }}>{message}</div>
    </main>
  );
}
