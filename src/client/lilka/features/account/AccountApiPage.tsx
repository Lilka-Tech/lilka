import type { CSSProperties, FormEvent } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { useApiConnection } from '@/client/lilka/features/account/useApiConnection';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { env } from '@/client/lilka/lib/env';

const pageStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const contentStyle: CSSProperties = {
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  maxWidth: 720,
};

const sectionStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-panel)',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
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

const statusPill = (connected: boolean): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '4px 10px',
  borderRadius: 999,
  fontSize: 11,
  fontWeight: 600,
  color: connected ? 'var(--lk-success, #16a34a)' : 'var(--lk-fg-3)',
  background: connected ? 'color-mix(in oklab, var(--lk-success, #16a34a) 12%, transparent)' : 'var(--lk-bg-2)',
});

export function AccountApiPage() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { connection, isConnected, connect, disconnect } = useApiConnection();
  const defaultEndpoint = env.VITE_API_URL ?? 'http://localhost:3001/trpc';
  const [endpoint, setEndpoint] = useState(connection?.endpoint ?? defaultEndpoint);
  const [token, setToken] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const onConnect = (event: FormEvent) => {
    event.preventDefault();
    setMessage(null);

    if (!isAuthenticated) {
      setMessage('Faça login antes de conectar a conta da API.');
      return;
    }

    if (!endpoint.trim() || !token.trim()) {
      setMessage('Informe endpoint e token da API.');
      return;
    }

    connect(endpoint, token);
    setToken('');
    setMessage('Conta da API conectada (mock).');
  };

  return (
    <div style={pageStyle}>
      <TopBar
        icon="Market"
        title="Conta da API"
        subtitle="Conecte o Lilka Desktop ao backend remoto."
        right={
          <Button type="button" variant="ghost" onClick={() => navigate('/chat')}>
            Voltar
          </Button>
        }
      />

      <div style={contentStyle}>
        <div style={statusPill(isConnected)}>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: 'currentColor',
            }}
          />
          {isConnected ? 'Conectado' : 'Desconectado'}
        </div>

        {connection && (
          <section style={sectionStyle} aria-label="Conexão ativa">
            <div style={{ fontSize: 13, fontWeight: 600 }}>Conexão ativa (mock)</div>
            <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Endpoint: {connection.endpoint}</div>
            <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Token: {connection.tokenPreview}</div>
            <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
              Conectado em: {new Date(connection.connectedAt).toLocaleString()}
            </div>
            <Button type="button" variant="ghost" onClick={disconnect}>
              Desconectar
            </Button>
          </section>
        )}

        <form style={sectionStyle} onSubmit={onConnect}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon name="Market" size="sm" style={{ width: 16, height: 16, color: 'var(--lk-accent)' }} />
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 650 }}>Conectar conta</h2>
          </div>

          <div style={fieldStyle}>
            <label htmlFor="api-endpoint" style={labelStyle}>
              Endpoint da API
            </label>
            <input
              id="api-endpoint"
              style={inputStyle}
              value={endpoint}
              onChange={(event) => setEndpoint(event.target.value)}
              placeholder="http://localhost:3001/trpc"
            />
          </div>

          <div style={fieldStyle}>
            <label htmlFor="api-token" style={labelStyle}>
              Token de acesso (mock)
            </label>
            <input
              id="api-token"
              style={inputStyle}
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="cole um token de teste"
            />
          </div>

          {!isAuthenticated && (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--lk-warning, #d97706)' }}>
              Você precisa entrar na conta Lilka antes de conectar a API.
            </p>
          )}

          {message && (
            <p role="status" style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-2)' }}>
              {message}
            </p>
          )}

          <Button type="submit" variant="primary">
            {isConnected ? 'Atualizar conexão' : 'Conectar API'}
          </Button>
        </form>
      </div>
    </div>
  );
}
