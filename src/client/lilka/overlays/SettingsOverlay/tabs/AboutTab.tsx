import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { Kv } from '../../../components/molecules/Kv/index.js';

export function AboutTab() {
  const { user, isAuthenticated } = useAuth();

  const userLabel = isAuthenticated ? (user?.name ?? user?.email ?? 'Autenticado') : 'Não autenticado';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>Lilka</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Plataforma de orquestração de agentes IA.</div>
      </div>

      <div
        style={{
          padding: 12,
          background: 'var(--lk-bg-2)',
          border: '1px solid var(--lk-border)',
          borderRadius: 'var(--lk-r-sm)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <Kv k="versão" v="0.x redesign" />
        <Kv k="build" v="development" />
        <Kv k="usuário" v={userLabel} />
      </div>
    </div>
  );
}
