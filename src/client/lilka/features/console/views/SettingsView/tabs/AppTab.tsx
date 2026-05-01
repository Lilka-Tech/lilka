import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { trpc } from '@/client/lilka/service';
import { BUILTIN_COLOR_THEME_ID, BUILTIN_ICON_THEME_ID, type ColorThemeManifest, type IconThemeManifest } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceMarketplace } from './appearance-marketplace';
import { ColorThemeSwatch } from './ColorThemeSwatch';
import { SettingsSkeleton } from './SettingsSkeleton';

const USE_DEFAULT_VALUE = '__use-default__';

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  padding: 14,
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

const mutedStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: 10,
};

export function AppTab() {
  const utils = trpc.useUtils();
  const { preferences, updatePreferences } = useWorkspacePreferences();
  const settingsQuery = trpc.appearanceRouter.getAppearanceSettings.useQuery();
  const colorThemesQuery = trpc.appearanceRouter.listAvailableColorThemes.useQuery();
  const iconThemesQuery = trpc.appearanceRouter.listAvailableIconThemes.useQuery();
  const productIconThemesQuery = trpc.appearanceRouter.listAvailableProductIconThemes.useQuery();
  const updateSettings = trpc.appearanceRouter.updateAppearanceSettings.useMutation({
    onSuccess: () => {
      void utils.appearanceRouter.getAppearanceSettings.invalidate();
      void utils.appearanceRouter.getEffectiveColorTheme.invalidate();
      void utils.appearanceRouter.getActiveAppearance.invalidate();
    },
  });
  const resetSettings = trpc.appearanceRouter.resetAppearanceSettings.useMutation({
    onSuccess: () => {
      void utils.appearanceRouter.getAppearanceSettings.invalidate();
      void utils.appearanceRouter.getEffectiveColorTheme.invalidate();
      void utils.appearanceRouter.getActiveAppearance.invalidate();
    },
  });

  const settings = settingsQuery.data;
  const colorThemeId = settings?.colorThemeId ?? BUILTIN_COLOR_THEME_ID;
  const defaultIconThemeId = settings?.iconThemeBySpace.default ?? BUILTIN_ICON_THEME_ID;
  const codeIconThemeId = settings?.iconThemeBySpace.code ?? USE_DEFAULT_VALUE;
  const coworkIconThemeId = settings?.iconThemeBySpace.cowork ?? USE_DEFAULT_VALUE;
  const colorThemes = withMissingColorTheme(colorThemesQuery.data ?? [], colorThemeId);
  const iconThemes = withMissingIconTheme(iconThemesQuery.data ?? [], defaultIconThemeId);
  const defaultIconLabel = iconThemes.find((theme) => theme.id === defaultIconThemeId)?.label ?? defaultIconThemeId;
  const productIconThemeId = settings?.productIconThemeId ?? USE_DEFAULT_VALUE;
  const productIconThemes = productIconThemesQuery.data ?? [];
  const isBusy = updateSettings.isPending || resetSettings.isPending;

  const isInitialLoading = settingsQuery.isLoading && colorThemesQuery.isLoading && iconThemesQuery.isLoading;

  if (isInitialLoading) {
    return <SettingsSkeleton />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>Aparência</div>
        <div style={mutedStyle}>Temas globais, ícones de arquivos e layout do workspace.</div>
      </div>

      <section style={cardStyle} aria-labelledby="appearance-color-theme-title">
        <SectionTitle
          id="appearance-color-theme-title"
          icon="Settings"
          title="Tema de cores"
          description="Aplica o color theme global resolvido pelo módulo Appearance."
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <AppearanceSelect
              id="appearance-color-theme-select"
              label="Tema global"
              value={colorThemeId}
              disabled={settingsQuery.isLoading || colorThemesQuery.isLoading || isBusy}
              options={colorThemes.map((theme) => ({ value: theme.id, label: theme.label, missing: theme.missing }))}
              onChange={(value) => updateSettings.mutate({ colorThemeId: value })}
            />
          </div>
          <ColorThemeSwatch preview={colorThemes.find((theme) => theme.id === colorThemeId)?.preview} size={14} />
        </div>
        <div style={rowStyle}>
          <Button
            size="sm"
            variant="default"
            disabled={isBusy || colorThemeId === BUILTIN_COLOR_THEME_ID}
            onClick={() => updateSettings.mutate({ colorThemeId: BUILTIN_COLOR_THEME_ID })}
          >
            Resetar tema
          </Button>
          <span style={mutedStyle}>{colorThemes.find((theme) => theme.id === colorThemeId)?.sourceExtensionId ?? 'Tema indisponível'}</span>
        </div>
      </section>

      <section style={cardStyle} aria-labelledby="appearance-icon-theme-title">
        <SectionTitle id="appearance-icon-theme-title" icon="Folder" title="Ícones de arquivos" description="Tema padrão e overrides por espaço." />
        <div style={gridStyle}>
          <AppearanceSelect
            id="appearance-default-icon-theme-select"
            label="Padrão"
            value={defaultIconThemeId}
            disabled={settingsQuery.isLoading || iconThemesQuery.isLoading || isBusy}
            options={iconThemes.map((theme) => ({ value: theme.id, label: theme.label, missing: theme.missing }))}
            onChange={(value) => updateSettings.mutate({ iconThemeBySpace: { default: value } })}
          />
          <AppearanceSelect
            id="appearance-code-icon-theme-select"
            label="Code"
            value={codeIconThemeId}
            disabled={settingsQuery.isLoading || iconThemesQuery.isLoading || isBusy}
            options={[
              { value: USE_DEFAULT_VALUE, label: `Usar padrão (${defaultIconLabel})` },
              ...withMissingIconTheme(iconThemesQuery.data ?? [], settings?.iconThemeBySpace.code ?? null).map((theme) => ({
                value: theme.id,
                label: theme.label,
                missing: theme.missing,
              })),
            ]}
            onChange={(value) => updateSettings.mutate({ iconThemeBySpace: { code: value === USE_DEFAULT_VALUE ? null : value } })}
          />
          <AppearanceSelect
            id="appearance-cowork-icon-theme-select"
            label="Cowork"
            value={coworkIconThemeId}
            disabled={settingsQuery.isLoading || iconThemesQuery.isLoading || isBusy}
            options={[
              { value: USE_DEFAULT_VALUE, label: `Usar padrão (${defaultIconLabel})` },
              ...withMissingIconTheme(iconThemesQuery.data ?? [], settings?.iconThemeBySpace.cowork ?? null).map((theme) => ({
                value: theme.id,
                label: theme.label,
                missing: theme.missing,
              })),
            ]}
            onChange={(value) => updateSettings.mutate({ iconThemeBySpace: { cowork: value === USE_DEFAULT_VALUE ? null : value } })}
          />
        </div>
      </section>

      {productIconThemes.length > 0 && (
        <section style={cardStyle} aria-labelledby="appearance-product-icon-theme-title">
          <SectionTitle
            id="appearance-product-icon-theme-title"
            icon="Box"
            title="Ícones do produto"
            description="Tema de ícones da interface (sidebar, activity bar, status bar)."
          />
          <AppearanceSelect
            id="appearance-product-icon-theme-select"
            label="Product icon theme"
            value={productIconThemeId}
            disabled={settingsQuery.isLoading || productIconThemesQuery.isLoading || isBusy}
            options={[
              { value: USE_DEFAULT_VALUE, label: 'Nenhum (usar padrão Lucide)' },
              ...productIconThemes.map((theme) => ({ value: theme.id, label: theme.label })),
            ]}
            onChange={(value) => updateSettings.mutate({ productIconThemeId: value === USE_DEFAULT_VALUE ? null : value })}
          />
        </section>
      )}

      <section style={cardStyle} aria-labelledby="appearance-layout-title">
        <SectionTitle id="appearance-layout-title" icon="Box" title="Layout" description="Preferências locais de organização do workspace." />
        <div style={gridStyle}>
          <PreferenceSelect
            id="appearance-code-activity-placement"
            label="Activity bar do Code"
            value={preferences.codeActivityPlacement}
            options={['left', 'top', 'bottom']}
            onChange={(value) => updatePreferences({ codeActivityPlacement: value as typeof preferences.codeActivityPlacement })}
          />
          <PreferenceSelect
            id="appearance-code-chat-placement"
            label="Chat do Code"
            value={preferences.codeChatPlacement}
            options={['right', 'left', 'bottom']}
            onChange={(value) => updatePreferences({ codeChatPlacement: value as typeof preferences.codeChatPlacement })}
          />
          <PreferenceSelect
            id="appearance-code-panel-placement"
            label="Terminal do Code"
            value={preferences.codePanelPlacement}
            options={['bottom', 'right']}
            onChange={(value) => updatePreferences({ codePanelPlacement: value as typeof preferences.codePanelPlacement })}
          />
        </div>
      </section>

      <AppearanceMarketplace />

      {(settingsQuery.error || colorThemesQuery.error || iconThemesQuery.error || updateSettings.error || resetSettings.error) && (
        <div role="alert" style={{ ...mutedStyle, color: 'var(--lk-err)' }}>
          Não foi possível carregar ou salvar Appearance. O app mantém o fallback built-in.
        </div>
      )}
      <div style={rowStyle}>
        <Button size="sm" variant="default" disabled={isBusy} onClick={() => resetSettings.mutate()}>
          Resetar aparência
        </Button>
      </div>
    </div>
  );
}

function SectionTitle({ id, icon, title, description }: { id: string; icon: 'Settings' | 'Folder' | 'Box'; title: string; description: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, minWidth: 0 }}>
      <Icon name={icon} size="sm" />
      <div style={{ minWidth: 0 }}>
        <h2 id={id} style={{ margin: 0, fontSize: 12.5, fontWeight: 650 }}>
          {title}
        </h2>
        <div style={mutedStyle}>{description}</div>
      </div>
    </div>
  );
}

function AppearanceSelect({
  id,
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string; missing?: boolean }>;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label htmlFor={id} style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <span style={labelStyle}>{label}</span>
      <select id={id} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} style={{ ...inputStyle, width: '100%' }}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
            {option.missing ? ' (indisponível)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

function PreferenceSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <label htmlFor={id} style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <span style={labelStyle}>{label}</span>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} style={{ ...inputStyle, width: '100%' }}>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

function withMissingColorTheme(themes: ColorThemeManifest[], selectedId: string): Array<ColorThemeManifest & { missing?: boolean }> {
  if (!selectedId || themes.some((theme) => theme.id === selectedId)) return themes;
  return [...themes, { id: selectedId, label: selectedId, sourceExtensionId: 'missing', missing: true }];
}

function withMissingIconTheme(themes: IconThemeManifest[], selectedId: string | null): Array<IconThemeManifest & { missing?: boolean }> {
  if (!selectedId || themes.some((theme) => theme.id === selectedId)) return themes;
  return [...themes, { id: selectedId, label: selectedId, sourceExtensionId: 'missing', capabilities: {}, missing: true }];
}
