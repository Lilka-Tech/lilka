import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { trpc } from '@/client/lilka/service';
import type { AppearanceFileIconName } from '@/server/shared/schemas/appearance-schemas';

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-bg-2)',
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  flexWrap: 'wrap',
};

const labelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
};

const segmentedStyle: CSSProperties = {
  display: 'inline-flex',
  gap: 4,
  padding: 4,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
};

const DEFAULT_ICON_FALLBACK = {
  file: 'File' as AppearanceFileIconName,
  folder: 'Folder' as AppearanceFileIconName,
  folderOpen: 'Folder' as AppearanceFileIconName,
};

export function AppTab() {
  const { theme, setTheme } = useTheme();
  const { preferences, activeTheme, activeIconTheme, updatePreferences, applyTheme, applyIconTheme } = useWorkspacePreferences();
  const utils = trpc.useUtils();
  const themesQuery = trpc.appearanceRouter.listThemes.useQuery();
  const iconThemesQuery = trpc.appearanceRouter.listIconThemes.useQuery();
  const [themeName, setThemeName] = useState('Meu tema');
  const [modeHint, setModeHint] = useState<'light' | 'dark'>('dark');
  const [tokens, setTokens] = useState({
    '--lk-bg': 'oklch(0.17 0.008 300)',
    '--lk-panel': 'oklch(0.21 0.009 300)',
    '--lk-fg': 'oklch(0.97 0.005 300)',
    '--lk-accent': 'oklch(0.75 0.16 300)',
  });
  const [iconThemeName, setIconThemeName] = useState('File icons');

  const createTheme = trpc.appearanceRouter.createTheme.useMutation({
    onSuccess: () => {
      void utils.appearanceRouter.listThemes.invalidate();
      void utils.appearanceRouter.getActiveAppearance.invalidate();
    },
  });
  const createIconTheme = trpc.appearanceRouter.createIconTheme.useMutation({
    onSuccess: () => {
      void utils.appearanceRouter.listIconThemes.invalidate();
      void utils.appearanceRouter.getActiveAppearance.invalidate();
    },
  });
  const publishListing = trpc.marketplaceRouter.publishListing.useMutation({
    onSuccess: () => void utils.marketplaceRouter.listListings.invalidate(),
  });

  const activeThemeArtifact = useMemo(() => {
    if (!activeTheme) return null;
    return {
      manifestVersion: '1.0' as const,
      type: 'theme' as const,
      name: activeTheme.name,
      description: `Tema visual ${activeTheme.name}`,
      semver: '1.0.0',
      modeHint: activeTheme.modeHint,
      tokens: activeTheme.tokens,
    };
  }, [activeTheme]);

  const activeIconThemeArtifact = useMemo(() => {
    if (!activeIconTheme) return null;
    return {
      manifestVersion: '1.0' as const,
      type: 'iconTheme' as const,
      name: activeIconTheme.name,
      description: `Tema de ícones ${activeIconTheme.name}`,
      semver: '1.0.0',
      fileIcons: activeIconTheme.fileIcons,
      folderIcons: activeIconTheme.folderIcons,
      fallback: activeIconTheme.fallback,
    };
  }, [activeIconTheme]);

  const updateToken = (token: keyof typeof tokens, value: string) => {
    setTokens((current) => ({ ...current, [token]: value }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>Aparência</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Tema, ícones de arquivos e layout do workspace.</div>
      </div>

      <section style={cardStyle}>
        <div style={rowStyle}>
          <Icon name={theme === 'dark' ? 'Moon' : 'Sun'} size="sm" />
          <div style={{ flex: 1, minWidth: 180 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>Tema base</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Use claro/escuro quando nenhum tema instalado estiver ativo.</div>
          </div>
          <fieldset style={{ ...segmentedStyle, margin: 0 }} aria-label="Tema da interface">
            <Button
              variant={!activeTheme && theme === 'light' ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => {
                applyTheme(null);
                setTheme('light');
              }}
              leftIcon={<Icon name="Sun" size="sm" />}
            >
              Claro
            </Button>
            <Button
              variant={!activeTheme && theme === 'dark' ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => {
                applyTheme(null);
                setTheme('dark');
              }}
              leftIcon={<Icon name="Moon" size="sm" />}
            >
              Escuro
            </Button>
          </fieldset>
        </div>
      </section>

      <section style={cardStyle}>
        <div style={{ fontSize: 12.5, fontWeight: 600 }}>Layout</div>
        <PreferenceSelect
          label="Activity bar do Code"
          value={preferences.codeActivityPlacement}
          options={['left', 'top', 'bottom']}
          onChange={(value) => updatePreferences({ codeActivityPlacement: value as typeof preferences.codeActivityPlacement })}
        />
        <PreferenceSelect
          label="Chat do Code"
          value={preferences.codeChatPlacement}
          options={['right', 'left', 'bottom']}
          onChange={(value) => updatePreferences({ codeChatPlacement: value as typeof preferences.codeChatPlacement })}
        />
        <PreferenceSelect
          label="Terminal do Code"
          value={preferences.codePanelPlacement}
          options={['bottom', 'right']}
          onChange={(value) => updatePreferences({ codePanelPlacement: value as typeof preferences.codePanelPlacement })}
        />
      </section>

      <section style={cardStyle}>
        <div style={{ ...rowStyle, alignItems: 'flex-end' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 180 }}>
            <span style={labelStyle}>Novo tema</span>
            <input value={themeName} onChange={(event) => setThemeName(event.target.value)} style={inputStyle} />
          </label>
          <PreferenceSelect label="Modo" value={modeHint} options={['light', 'dark']} onChange={(value) => setModeHint(value as 'light' | 'dark')} />
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Icon name="Plus" size="sm" />}
            disabled={!themeName.trim() || createTheme.isPending}
            onClick={() =>
              createTheme.mutate({
                manifestVersion: '1.0',
                type: 'theme',
                name: themeName.trim(),
                description: `Tema visual ${themeName.trim()}`,
                semver: '1.0.0',
                modeHint,
                tokens,
                apply: true,
              })
            }
          >
            Criar e aplicar
          </Button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
          {(Object.keys(tokens) as Array<keyof typeof tokens>).map((token) => (
            <label key={token} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={labelStyle}>{token}</span>
              <input
                value={tokens[token]}
                onChange={(event) => updateToken(token, event.target.value)}
                style={{ ...inputStyle, fontFamily: 'var(--lk-ff-mono)' }}
              />
            </label>
          ))}
        </div>
        <div style={rowStyle}>
          {(themesQuery.data ?? []).map((item) => (
            <Button key={item.id} size="sm" variant={activeTheme?.id === item.id ? 'primary' : 'default'} onClick={() => applyTheme(item.id)}>
              {item.name}
            </Button>
          ))}
          {activeThemeArtifact && (
            <Button
              size="sm"
              leftIcon={<Icon name="Market" size="sm" />}
              disabled={publishListing.isPending}
              onClick={() =>
                publishListing.mutate({
                  type: 'theme',
                  title: activeThemeArtifact.name,
                  description: activeThemeArtifact.description,
                  tags: ['theme', 'appearance'],
                  price: 0,
                  currency: 'usd',
                  packageJson: activeThemeArtifact,
                })
              }
            >
              Publicar tema ativo
            </Button>
          )}
        </div>
      </section>

      <section style={cardStyle}>
        <div style={{ ...rowStyle, alignItems: 'flex-end' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 180 }}>
            <span style={labelStyle}>Novo tema de ícones</span>
            <input value={iconThemeName} onChange={(event) => setIconThemeName(event.target.value)} style={inputStyle} />
          </label>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Icon name="Plus" size="sm" />}
            disabled={!iconThemeName.trim() || createIconTheme.isPending}
            onClick={() =>
              createIconTheme.mutate({
                manifestVersion: '1.0',
                type: 'iconTheme',
                name: iconThemeName.trim(),
                description: `Tema de ícones ${iconThemeName.trim()}`,
                semver: '1.0.0',
                fileIcons: { '.ts': 'Code', '.tsx': 'Code', '.json': 'Settings', '.md': 'Prompt', '.db': 'DB' },
                folderIcons: { '.specs': 'Sparkles', src: 'Code', test: 'Check' },
                fallback: DEFAULT_ICON_FALLBACK,
                apply: true,
              })
            }
          >
            Criar e aplicar
          </Button>
        </div>
        <div style={rowStyle}>
          <Button size="sm" variant={!activeIconTheme ? 'primary' : 'default'} onClick={() => applyIconTheme(null)}>
            Padrão
          </Button>
          {(iconThemesQuery.data ?? []).map((item) => (
            <Button key={item.id} size="sm" variant={activeIconTheme?.id === item.id ? 'primary' : 'default'} onClick={() => applyIconTheme(item.id)}>
              {item.name}
            </Button>
          ))}
          {activeIconThemeArtifact && (
            <Button
              size="sm"
              leftIcon={<Icon name="Market" size="sm" />}
              disabled={publishListing.isPending}
              onClick={() =>
                publishListing.mutate({
                  type: 'iconTheme',
                  title: activeIconThemeArtifact.name,
                  description: activeIconThemeArtifact.description,
                  tags: ['icons', 'appearance'],
                  price: 0,
                  currency: 'usd',
                  packageJson: activeIconThemeArtifact,
                })
              }
            >
              Publicar ícones ativos
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}

function PreferenceSelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={labelStyle}>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} style={{ ...inputStyle, minWidth: 150 }}>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}
