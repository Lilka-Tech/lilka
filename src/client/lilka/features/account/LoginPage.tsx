import type { CSSProperties, FormEvent } from 'react';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useAuth } from '@/client/lilka/contexts/AuthContext';

const pageStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  background: 'var(--lk-bg)',
};

const cardStyle: CSSProperties = {
  width: 'min(420px, 100%)',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-md)',
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-2)',
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

const fieldStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const labelStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
};

const inputStyle: CSSProperties = {
  height: 38,
  borderRadius: 'var(--lk-r-sm)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '0 12px',
  fontSize: 13,
  fontFamily: 'inherit',
};

const socialButtonStyle: CSSProperties = {
  width: '100%',
  height: 40,
  borderRadius: 'var(--lk-r-sm)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 10,
  fontSize: 13,
  fontWeight: 600,
  fontFamily: 'inherit',
  cursor: 'pointer',
};

const dividerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  color: 'var(--lk-fg-4)',
  fontSize: 11,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
};

const dividerLineStyle: CSSProperties = {
  flex: 1,
  height: 1,
  background: 'var(--lk-border)',
};

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h6.5c-.3 1.4-1.1 2.6-2.3 3.4v2.8h3.7c2.2-2 3.6-5 3.6-8.2z" />
      <path fill="#34A853" d="M12 24c3.1 0 5.7-1 7.6-2.7l-3.7-2.8c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.8H1.4v2.9C3.3 21.5 7.3 24 12 24z" />
      <path fill="#FBBC05" d="M5.6 14.8c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V7.3H1.4C.5 9.1 0 11.3 0 13.5s.5 4.4 1.4 6.2l4.2-2.9z" />
      <path fill="#EA4335" d="M12 4.8c1.7 0 3.2.6 4.4 1.7l3.3-3.3C17.7 1.2 15.1 0 12 0 7.3 0 3.3 2.5 1.4 6.3l4.2 2.9C6.5 6.8 9 4.8 12 4.8z" />
    </svg>
  );
}

function FacebookMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#1877F2" d="M24 12.07C24 5.41 18.63 0 12 0S0 5.41 0 12.07c0 6.02 4.39 11.02 10.13 11.93v-8.44H7.08v-3.5h3.05V9.41c0-3.01 1.79-4.67 4.54-4.67 1.31 0 2.68.23 2.68.23v2.95h-1.51c-1.49 0-1.95.92-1.95 1.87v2.25h3.32l-.53 3.5h-2.79v8.44C19.61 23.09 24 18.09 24 12.07z" />
    </svg>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const { isAuthenticated, mockLogin, mockSocialLogin } = useAuth();
  const [name, setName] = useState('Caleul');
  const [email, setEmail] = useState('caleul@lilka.local');
  const [password, setPassword] = useState('demo1234');
  const [error, setError] = useState<string | null>(null);
  const [socialMessage, setSocialMessage] = useState<string | null>(null);

  if (isAuthenticated) {
    return <Navigate to="/chat" replace />;
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSocialMessage(null);

    if (!name.trim() || !email.trim()) {
      setError('Informe nome e e-mail para continuar.');
      return;
    }

    if (password.trim().length < 4) {
      setError('Use uma senha mock com pelo menos 4 caracteres.');
      return;
    }

    mockLogin({ name: name.trim(), email: email.trim() });
    navigate('/chat');
  };

  const onSocialLogin = (provider: 'google' | 'facebook') => {
    setError(null);
    setSocialMessage(`Login com ${provider === 'google' ? 'Google' : 'Facebook'} simulado. Integração real em breve.`);
    mockSocialLogin(provider);
    navigate('/chat');
  };

  return (
    <div style={pageStyle}>
      <form style={cardStyle} onSubmit={onSubmit} aria-labelledby="login-title">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Icon name="User" size="md" style={{ width: 20, height: 20, color: 'var(--lk-accent)' }} />
          <div>
            <h1 id="login-title" style={{ margin: 0, fontSize: 18, fontWeight: 650, color: 'var(--lk-fg)' }}>
              Entrar no Lilka
            </h1>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--lk-fg-3)' }}>
              Autenticação mock local — OAuth real será conectado depois.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button type="button" style={socialButtonStyle} onClick={() => onSocialLogin('google')}>
            <GoogleMark />
            Continuar com Google
          </button>
          <button type="button" style={socialButtonStyle} onClick={() => onSocialLogin('facebook')}>
            <FacebookMark />
            Continuar com Facebook
          </button>
        </div>

        <div style={dividerStyle} aria-hidden="true">
          <span style={dividerLineStyle} />
          <span>ou e-mail</span>
          <span style={dividerLineStyle} />
        </div>

        <div style={fieldStyle}>
          <label htmlFor="login-name" style={labelStyle}>
            Nome
          </label>
          <input id="login-name" style={inputStyle} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" />
        </div>

        <div style={fieldStyle}>
          <label htmlFor="login-email" style={labelStyle}>
            E-mail
          </label>
          <input
            id="login-email"
            style={inputStyle}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
          />
        </div>

        <div style={fieldStyle}>
          <label htmlFor="login-password" style={labelStyle}>
            Senha (mock)
          </label>
          <input
            id="login-password"
            style={inputStyle}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
          />
        </div>

        {error && (
          <p role="alert" style={{ margin: 0, fontSize: 12, color: 'var(--lk-danger, #c53030)' }}>
            {error}
          </p>
        )}

        {socialMessage && (
          <p role="status" style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-3)' }}>
            {socialMessage}
          </p>
        )}

        <Button type="submit" variant="primary" style={{ width: '100%' }}>
          Entrar com e-mail
        </Button>
      </form>
    </div>
  );
}
