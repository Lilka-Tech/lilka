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

export function LoginPage() {
  const navigate = useNavigate();
  const { isAuthenticated, mockLogin } = useAuth();
  const [name, setName] = useState('Caleul');
  const [email, setEmail] = useState('caleul@lilka.local');
  const [password, setPassword] = useState('demo1234');
  const [error, setError] = useState<string | null>(null);

  if (isAuthenticated) {
    return <Navigate to="/chat" replace />;
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);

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
              Login mock local — Auth0 será conectado depois.
            </p>
          </div>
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

        <Button type="submit" variant="primary" style={{ width: '100%' }}>
          Entrar
        </Button>
      </form>
    </div>
  );
}
