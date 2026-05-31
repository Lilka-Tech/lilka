import type { CSSProperties } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';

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
    return <Fallback title="Link inválido" message="Token ausente na URL." />;
  }
  if (!isTokenFormatValid) {
    return <Fallback title="Link inválido" message="Este endereço não tem um token de compartilhamento válido." />;
  }

  return (
    <div style={rootStyle}>
      <div style={headerStyle}>
        <Icon name="Chat" size="md" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--lk-fg)' }}>Conversa compartilhada</div>
          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>token {rawToken.slice(0, 8)}...</div>
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '32px 20px', display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 22 }}>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Compartilhamento por link ainda não está disponível neste build local.</div>
          <Button variant="default" size="sm" onClick={() => window.history.back()}>
            Voltar
          </Button>
        </div>
      </div>
    </div>
  );
}

function Fallback({ title, message }: { title: string; message: string }) {
  return (
    <div style={{ ...rootStyle, alignItems: 'center', justifyContent: 'center', padding: 40, textAlign: 'center' }}>
      <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--lk-fg)' }}>{title}</div>
      <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 6 }}>{message}</div>
    </div>
  );
}
