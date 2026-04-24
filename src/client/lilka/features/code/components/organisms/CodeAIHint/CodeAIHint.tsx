import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FOCUS_CHAT_EVENT } from '../CodeChatPanel';

const asideStyle: CSSProperties = {
  width: 220,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
};

const headerStyle: CSSProperties = {
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
};

export function CodeAIHint() {
  const focusChat = () => window.dispatchEvent(new CustomEvent(FOCUS_CHAT_EVENT));

  return (
    <aside style={asideStyle} aria-label="AI assistant">
      <div style={headerStyle}>
        <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-accent)' }} />
        <span>AI</span>
      </div>

      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <p style={{ fontSize: 12, color: 'var(--lk-fg-3)', margin: 0, lineHeight: 1.45 }}>
          O chat com assistentes está no painel direito. Selecione um agente ou uma agência e converse sobre o arquivo aberto.
        </p>
        <button type="button" className="lk-btn lk-accent lk-sm" style={{ gap: 6, height: 30 }} onClick={focusChat}>
          <Icon name="Sparkles" size="sm" />
          Focar no chat
        </button>
      </div>
    </aside>
  );
}
