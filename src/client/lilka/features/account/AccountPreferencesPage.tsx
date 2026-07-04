import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';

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

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
};

const selectStyle: CSSProperties = {
  minWidth: 180,
  height: 34,
  borderRadius: 'var(--lk-r-sm)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '0 10px',
  fontFamily: 'inherit',
  fontSize: 12,
};

export function AccountPreferencesPage() {
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const { preferences, updatePreferences } = useWorkspacePreferences();

  return (
    <div style={pageStyle}>
      <TopBar
        icon="Settings"
        title="Preferências"
        subtitle="Ajustes locais do workspace Lilka."
        right={
          <Button type="button" variant="ghost" onClick={() => navigate('/chat')}>
            Voltar
          </Button>
        }
      />

      <div style={contentStyle}>
        <section style={sectionStyle} aria-labelledby="appearance-prefs-title">
          <h2 id="appearance-prefs-title" style={{ margin: 0, fontSize: 14, fontWeight: 650 }}>
            Aparência
          </h2>
          <div style={rowStyle}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Tema claro/escuro</div>
              <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Alterna o modo base quando nenhum tema do marketplace está ativo.</div>
            </div>
            <select
              aria-label="Tema claro ou escuro"
              style={selectStyle}
              value={theme}
              onChange={(event) => setTheme(event.target.value as 'light' | 'dark')}
            >
              <option value="light">Claro</option>
              <option value="dark">Escuro</option>
            </select>
          </div>
        </section>

        <section style={sectionStyle} aria-labelledby="workspace-prefs-title">
          <h2 id="workspace-prefs-title" style={{ margin: 0, fontSize: 14, fontWeight: 650 }}>
            Workspace
          </h2>

          <div style={rowStyle}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Chat do Code</div>
              <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Posição do painel de chat na tela de código.</div>
            </div>
            <select
              aria-label="Posição do chat no Code"
              style={selectStyle}
              value={preferences.codeChatPlacement}
              onChange={(event) =>
                updatePreferences({
                  codeChatPlacement: event.target.value as 'left' | 'right' | 'bottom',
                })
              }
            >
              <option value="right">Direita</option>
              <option value="left">Esquerda</option>
              <option value="bottom">Inferior</option>
            </select>
          </div>

          <div style={rowStyle}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Ocultar arquivos configurados</div>
              <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Esconde pastas como node_modules e dist no explorer.</div>
            </div>
            <input
              type="checkbox"
              checked={preferences.codeHideConfiguredFiles}
              onChange={(event) => updatePreferences({ codeHideConfiguredFiles: event.target.checked })}
              aria-label="Ocultar arquivos configurados"
            />
          </div>
        </section>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--lk-fg-3)', fontSize: 12 }}>
          <Icon name="Settings" size="sm" style={{ width: 14, height: 14 }} />
          Temas avançados continuam disponíveis em Console → Aparência.
        </div>
      </div>
    </div>
  );
}
