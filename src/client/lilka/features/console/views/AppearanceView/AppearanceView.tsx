import type { CSSProperties, ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card, CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { consolePanelContentStyle, consolePanelStyle, consoleTabSectionsCss, consoleViewRootStyle } from '@/client/lilka/features/console/consoleViewLayout';
import type { ColorThemeManifest, IconThemeManifest } from '@/server/shared/schemas/appearance-schemas';
import { NATIVE_ICON_NAMES, NATIVE_THEME_NAMES } from '@/server/shared/types/appearance-native-names';
import { MarketplacePublishDialog } from '../MarketView/MarketplacePublishDialog';
import { createThemeDraft, sourceLabel, type ThemeDraft, themeDraftFromLocal, themeDraftToArtifact } from './appearanceView.mappers';
import { useAppearanceIcons } from './useAppearanceIcons';
import { useAppearanceThemes } from './useAppearanceThemes';

type AppearanceTabId = 'themes' | 'icons';

const TABS: TopBarTabDef[] = [
  { id: 'themes', label: 'Themes', icon: 'Settings' },
  { id: 'icons', label: 'Icons', icon: 'File' },
];

const responsiveManagerGridStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
  minWidth: 0,
};

const fieldLabelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  minWidth: 0,
};

const inputStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  height: 32,
  minHeight: 32,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '0 8px',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
};

const colorInputStyle: CSSProperties = {
  ...inputStyle,
  width: 44,
  flex: '0 0 44px',
  padding: 2,
  cursor: 'pointer',
};

const colorFieldControlStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
};

const colorTextInputStyle: CSSProperties = {
  ...inputStyle,
  fontFamily: 'var(--lk-ff-mono)',
  textTransform: 'uppercase',
};

const listBodyStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: 12,
  minWidth: 0,
};

const actionRowStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 6,
  flexWrap: 'wrap',
};

const helperTextStyle: CSSProperties = {
  fontSize: 11.5,
  lineHeight: 1.45,
  color: 'var(--lk-fg-3)',
  overflowWrap: 'anywhere',
};

export function AppearanceView() {
  const [tab, setTab] = useState<AppearanceTabId>('themes');

  return (
    <section style={consoleViewRootStyle} aria-label="Appearance">
      <TopBar ariaLabel="Appearance sections" tabs={TABS} activeTab={tab} onTabChange={(id) => setTab(id as AppearanceTabId)} />

      <div id={`appearance-panel-${tab}`} role="tabpanel" aria-labelledby={`appearance-tab-${tab}`} style={consolePanelStyle}>
        <div className="lk-console-tab-sections" style={consolePanelContentStyle}>
          <style>{consoleTabSectionsCss}</style>
          {tab === 'themes' ? <ThemeManager /> : null}
          {tab === 'icons' ? <IconThemeManager /> : null}
        </div>
      </div>
    </section>
  );
}

export function ThemeManager() {
  const { clearError, activeThemeId, availableThemes, busy, errorMessage, isLoading, localThemes, message, removeTheme, saveTheme, selectTheme } =
    useAppearanceThemes();
  const [draft, setDraft] = useState<ThemeDraft>(() => createThemeDraft());
  const [editing, setEditing] = useState(false);
  const [publishing, setPublishing] = useState<{ id: string; name: string; description: string; semver: string } | null>(null);
  const hasThemes = availableThemes.length > 0;
  const [pendingRemove, setPendingRemove] = useState<{ id: string; name: string } | null>(null);
  const handleSaveTheme = async () => {
    const savedTheme = await saveTheme(draft);
    if (savedTheme) setDraft(themeDraftFromLocal(savedTheme));
  };

  return (
    <div style={responsiveManagerGridStyle}>
      <Card title="Temas disponíveis" subtitle={`${availableThemes.length} itens instalados`} right={<Chip>{availableThemes.length}</Chip>} pad={false}>
        <div style={listBodyStyle}>
          <Button
            variant="primary"
            onClick={() => {
              setDraft(createThemeDraft());
              clearError();
              setEditing(true);
            }}
          >
            Criar tema
          </Button>
          {errorMessage ? (
            <InlineStatus tone="error" icon="X" compact>
              Não foi possível atualizar a aparência. {errorMessage}
            </InlineStatus>
          ) : message ? (
            <InlineStatus tone="success" icon="Check" compact>
              {message}
            </InlineStatus>
          ) : null}
          {isLoading ? <SmallMutedText role="status">Carregando temas salvos...</SmallMutedText> : null}
          {!isLoading && !hasThemes ? (
            <EmptyState
              icon="Settings"
              title="Nenhum tema instalado"
              description="Use Criar tema para criar um tema local. Temas instalados aparecerão nesta lista."
              density="inline"
            />
          ) : null}
          {!isLoading && hasThemes ? (
            <ConsoleCatalogGrid
              items={availableThemes.map((theme) =>
                themeToGridItem(
                  theme,
                  Boolean(activeThemeId && theme.id === activeThemeId),
                  busy,
                  selectTheme,
                  (id) => {
                    clearError();
                    setPendingRemove({ id, name: theme.label });
                  },
                  (id) => {
                    const theme = localThemes.find((item) => item.id === id);
                    if (theme) {
                      setDraft(themeDraftFromLocal(theme));
                      clearError();
                      setEditing(true);
                    }
                  },
                  async (id) => {
                    const theme = editing && draft.id === id ? await saveTheme(draft) : localThemes.find((item) => item.id === id);
                    if (theme) {
                      const value = themeDraftFromLocal(theme);
                      if (editing && draft.id === id) setDraft(value);
                      setPublishing({ id, name: value.name, description: value.description, semver: value.semver });
                    }
                  },
                ),
              )}
              searchPlaceholder="Buscar temas..."
              ariaLabel="Temas disponíveis"
            />
          ) : null}
        </div>
      </Card>

      {editing && (
        <Card title={draft.id ? 'Editar tema' : 'Criar tema'} pad>
          <ThemeSurfaceEditorBody draft={draft} busy={busy} onChange={setDraft} onSave={() => void handleSaveTheme()} saving={busy} />
          <Button variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
            Fechar editor
          </Button>
        </Card>
      )}
      {publishing && <MarketplacePublishDialog initialTheme={publishing} onClose={() => setPublishing(null)} />}
      <ConfirmDialog
        isOpen={Boolean(pendingRemove)}
        title="Remover tema"
        message={
          pendingRemove ? `Remover "${pendingRemove.name}" deste dispositivo? Os projetos continuam disponíveis. O item pode ser instalado novamente.` : ''
        }
        confirmLabel="Remover tema"
        isPending={busy}
        errorMessage={errorMessage}
        onCancel={() => {
          if (!busy) setPendingRemove(null);
        }}
        onConfirm={() => {
          if (pendingRemove)
            void removeTheme(pendingRemove.id).then((removed) => {
              if (removed) setPendingRemove(null);
            });
        }}
      />
    </div>
  );
}

export function IconThemeManager() {
  const { clearError, activeIconThemeId, availableIconThemes, busy, errorMessage, isLoading, message, removeIconTheme, renameIconTheme, selectIconTheme } =
    useAppearanceIcons();
  const hasIconThemes = availableIconThemes.length > 0;
  const [pendingRemove, setPendingRemove] = useState<{ id: string; name: string } | null>(null);

  const [editingIcon, setEditingIcon] = useState<{ id: string; name: string } | null>(null);

  return (
    <div style={responsiveManagerGridStyle}>
      <CollapsibleCard
        defaultExpanded={false}
        title="Ícones disponíveis"
        subtitle={`${availableIconThemes.length} pacotes instalados`}
        right={<Chip>{availableIconThemes.length}</Chip>}
      >
        <div style={listBodyStyle}>
          {errorMessage ? (
            <InlineStatus tone="error" icon="X" compact>
              Não foi possível atualizar a aparência. {errorMessage}
            </InlineStatus>
          ) : message ? (
            <InlineStatus tone="success" icon="Check" compact>
              {message}
            </InlineStatus>
          ) : null}
          {isLoading ? <SmallMutedText role="status">Carregando temas de ícones...</SmallMutedText> : null}
          {!isLoading && !hasIconThemes ? (
            <EmptyState
              icon="File"
              title="Nenhum tema de ícones instalado"
              description="Instale ou adicione um pacote de ícones para aplicar em Code e Cowork."
              density="inline"
            />
          ) : null}
          {!isLoading && hasIconThemes ? (
            <ConsoleCatalogGrid
              items={availableIconThemes.map((theme) =>
                iconThemeToGridItem(
                  theme,
                  Boolean(activeIconThemeId && theme.id === activeIconThemeId),
                  busy,
                  selectIconTheme,
                  (id) => {
                    clearError();
                    setPendingRemove({ id, name: theme.label });
                  },
                  () => {
                    clearError();
                    setEditingIcon({ id: theme.id, name: theme.label });
                  },
                  editingIcon?.id === theme.id ? (
                    <IconThemeRenameForm
                      key={theme.id}
                      initialName={editingIcon.name}
                      busy={busy}
                      errorMessage={errorMessage}
                      onCancel={() => {
                        if (!busy) {
                          clearError();
                          setEditingIcon(null);
                        }
                      }}
                      onSave={(name) => {
                        void renameIconTheme(theme.id, name).then((saved) => {
                          if (saved) setEditingIcon(null);
                        });
                      }}
                    />
                  ) : null,
                ),
              )}
              searchPlaceholder="Buscar pacotes de ícones..."
              ariaLabel="Ícones disponíveis"
            />
          ) : null}
        </div>
      </CollapsibleCard>
      <ConfirmDialog
        isOpen={Boolean(pendingRemove)}
        title="Remover pacote de ícones"
        message={
          pendingRemove ? `Remover "${pendingRemove.name}" deste dispositivo? Os projetos continuam disponíveis. O item pode ser instalado novamente.` : ''
        }
        confirmLabel="Remover pacote de ícones"
        isPending={busy}
        errorMessage={errorMessage}
        onCancel={() => {
          if (!busy) setPendingRemove(null);
        }}
        onConfirm={() => {
          if (pendingRemove)
            void removeIconTheme(pendingRemove.id).then((removed) => {
              if (removed) setPendingRemove(null);
            });
        }}
      />
    </div>
  );
}

function themeToGridItem(
  theme: ColorThemeManifest,
  active: boolean,
  disabled: boolean | undefined,
  onSelect: (themeId: string) => void,
  onRemove: (themeId: string) => void,
  onEdit: (themeId: string) => void,
  onPublish: (themeId: string) => void,
): ConsoleCatalogGridItem {
  return {
    id: theme.id,
    name: theme.label,
    meta: sourceLabel(theme.sourceExtensionId),
    iconNode: <ThemePreview theme={theme} />,
    searchableText: theme.sourceExtensionId ?? '',
    badges: (
      <>
        {active ? <Chip tone="ok">ativo</Chip> : null}
        {NATIVE_THEME_NAMES.some((name) => name === theme.label) ? <Chip>Nativo</Chip> : null}
      </>
    ),
    footer: (
      <div style={actionRowStyle}>
        {!NATIVE_THEME_NAMES.some((name) => name === theme.label) && (
          <>
            <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onEdit(theme.id)}>
              Editar
            </Button>
            <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onPublish(theme.id)}>
              Publicar no Marketplace
            </Button>
          </>
        )}
        {!active && !NATIVE_THEME_NAMES.some((name) => name === theme.label) ? (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void onRemove(theme.id)} leftIcon={<Icon name="Trash" size="sm" />}>
            Remover
          </Button>
        ) : null}
        <Button size="sm" variant={active ? 'default' : 'primary'} disabled={disabled || active} onClick={() => onSelect(theme.id)}>
          {disabled && !active ? 'Aplicando...' : active ? 'Selecionado' : 'Aplicar tema'}
        </Button>
      </div>
    ),
  };
}

function iconThemeToGridItem(
  theme: IconThemeManifest,
  active: boolean,
  disabled: boolean | undefined,
  onSelect: (themeId: string) => void,
  onRemove: (themeId: string) => void,
  onRename: () => void,
  renameForm: ReactNode,
): ConsoleCatalogGridItem {
  return {
    id: theme.id,
    name: theme.label,
    meta: sourceLabel(theme.sourceExtensionId),
    icon: 'File',
    searchableText: theme.sourceExtensionId ?? '',
    badges: (
      <>
        {active ? <Chip tone="ok">ativo</Chip> : null}
        {NATIVE_ICON_NAMES.some((name) => name === theme.label) ? <Chip>Nativo</Chip> : null}
        {theme.capabilities?.font ? <Chip>font</Chip> : null}
        {theme.capabilities?.svg ? <Chip>svg</Chip> : null}
      </>
    ),
    footer: (
      <div style={{ ...actionRowStyle, width: '100%' }}>
        {renameForm ||
          (!NATIVE_ICON_NAMES.some((name) => name === theme.label) ? (
            <Button size="sm" variant="ghost" disabled={disabled} onClick={onRename}>
              Renomear
            </Button>
          ) : null)}
        {!active && !NATIVE_ICON_NAMES.some((name) => name === theme.label) ? (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void onRemove(theme.id)} leftIcon={<Icon name="Trash" size="sm" />}>
            Remover
          </Button>
        ) : null}
        <Button size="sm" variant={active ? 'default' : 'primary'} disabled={disabled || active} onClick={() => onSelect(theme.id)}>
          {disabled && !active ? 'Aplicando...' : active ? 'Selecionado' : 'Aplicar ícones'}
        </Button>
      </div>
    ),
  };
}

export function IconThemeRenameForm({
  initialName,
  busy,
  errorMessage,
  onSave,
  onCancel,
}: {
  initialName: string;
  busy: boolean;
  errorMessage: string | null;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initialName);
  return (
    <form
      style={{ width: '100%', minWidth: 0, display: 'grid', gap: 8 }}
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && !busy) onSave(name.trim());
      }}
    >
      <label style={{ ...fieldLabelStyle, display: 'grid', gap: 6 }}>
        Novo nome do pacote de ícones
        <input autoFocus maxLength={120} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} style={inputStyle} />
      </label>
      {errorMessage ? (
        <p role="alert" style={{ margin: 0, color: 'var(--lk-err)', overflowWrap: 'anywhere' }}>
          {errorMessage}
        </p>
      ) : null}
      <div style={actionRowStyle}>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" size="sm" disabled={busy || !name.trim()}>
          {busy ? 'Salvando...' : 'Salvar nome'}
        </Button>
      </div>
    </form>
  );
}

function ThemePreview({ theme }: { theme: ColorThemeManifest }) {
  const bg = theme.preview?.background ?? theme.tokens?.['--lk-bg'] ?? '#282a36';
  const fg = theme.preview?.foreground ?? theme.tokens?.['--lk-fg'] ?? '#f8f8f2';
  const accent = theme.preview?.accent ?? theme.tokens?.['--lk-accent'] ?? '#bd93f9';
  return (
    <div style={{ width: 34, height: 26, borderRadius: 6, border: '1px solid var(--lk-border)', overflow: 'hidden', flex: '0 0 34px', background: bg }}>
      <div style={{ height: 7, background: accent }} />
      <div style={{ display: 'flex', gap: 3, padding: 4 }}>
        <span style={{ width: 10, height: 3, borderRadius: 2, background: fg }} />
        <span style={{ width: 6, height: 3, borderRadius: 2, background: accent }} />
      </div>
    </div>
  );
}

function ThemeSurfaceEditorBody({
  draft,
  busy,
  onChange,
  onSave,
  saving,
}: {
  draft: ThemeDraft;
  busy: boolean;
  onChange: (draft: ThemeDraft) => void;
  onSave: () => void;
  saving: boolean;
}) {
  const artifact = useMemo(() => themeDraftToArtifact(draft), [draft]);
  const editorColors = artifact.editor.colors as Record<string, string>;
  const update = <Key extends keyof ThemeDraft>(key: Key, value: ThemeDraft[Key]) => onChange({ ...draft, [key]: value });
  const canSave = Boolean(draft.name.trim() && draft.semver.trim()) && !busy;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={helperTextStyle}>Edite o tema local que será salvo para Code e Cowork. Nome e versão são obrigatórios.</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 138px), 1fr))', gap: 10 }}>
        <label style={fieldLabelStyle}>
          Nome do tema
          <input value={draft.name} onChange={(event) => update('name', event.target.value)} placeholder="One Dark Modern" style={inputStyle} />
        </label>
        <label style={fieldLabelStyle}>
          Versão
          <input value={draft.semver} onChange={(event) => update('semver', event.target.value)} placeholder="1.0.0" style={inputStyle} />
        </label>
        <label style={fieldLabelStyle}>
          Modo
          <select value={draft.modeHint} onChange={(event) => update('modeHint', event.target.value as ThemeDraft['modeHint'])} style={inputStyle}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </label>
      </div>

      <label style={fieldLabelStyle}>
        Descrição
        <input
          value={draft.description}
          onChange={(event) => update('description', event.target.value)}
          placeholder="Uso recomendado ou origem do tema"
          style={inputStyle}
        />
      </label>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 138px), 1fr))', gap: 10 }}>
        <ColorField label="Fundo" value={draft.background} onChange={(value) => update('background', value)} />
        <ColorField label="Panel" value={draft.panel} onChange={(value) => update('panel', value)} />
        <ColorField label="Texto" value={draft.foreground} onChange={(value) => update('foreground', value)} />
        <ColorField label="Accent" value={draft.accent} onChange={(value) => update('accent', value)} />
        <ColorField label="Borda" value={draft.border} onChange={(value) => update('border', value)} />
        <label style={fieldLabelStyle}>
          Ajuste da imagem
          <select
            value={draft.backgroundFit}
            onChange={(event) => update('backgroundFit', event.target.value as ThemeDraft['backgroundFit'])}
            style={inputStyle}
          >
            <option value="cover">Cover</option>
            <option value="contain">Contain</option>
            <option value="auto">Auto</option>
          </select>
        </label>
      </div>

      <label style={fieldLabelStyle}>
        Imagem de fundo
        <input
          value={draft.backgroundImage}
          onChange={(event) => update('backgroundImage', event.target.value)}
          placeholder="https://host/imagem.png"
          style={inputStyle}
        />
      </label>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 138px), 1fr))', gap: 10 }}>
        <label style={fieldLabelStyle}>
          Textura
          <select value={draft.texture} onChange={(event) => update('texture', event.target.value as ThemeDraft['texture'])} style={inputStyle}>
            <option value="none">Nenhuma</option>
            <option value="grid">Grid</option>
            <option value="dots">Dots</option>
            <option value="diagonal">Diagonal</option>
          </select>
        </label>
        <label style={fieldLabelStyle}>
          Opacidade
          <input
            type="range"
            min={0}
            max={0.6}
            step={0.02}
            value={draft.textureOpacity}
            onChange={(event) => update('textureOpacity', Number(event.target.value))}
            style={{ width: '100%', minHeight: 44 }}
          />
        </label>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 138px), 1fr))', gap: 10 }}>
        <ColorField label="Seleção" value={draft.editorSelection} onChange={(value) => update('editorSelection', value)} />
        <ColorField label="Linha ativa" value={draft.editorLineHighlight} onChange={(value) => update('editorLineHighlight', value)} />
        <ColorField label="Cursor" value={draft.editorCursor} onChange={(value) => update('editorCursor', value)} />
        <ColorField label="Busca" value={draft.editorSearchMatch} onChange={(value) => update('editorSearchMatch', value)} />
      </div>

      <ThemeSurfacePreview draft={draft} editorColors={editorColors} />

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        {!draft.name.trim() || !draft.semver.trim() ? <SmallMutedText>Informe nome e versão antes de salvar.</SmallMutedText> : <span />}
        <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} disabled={!canSave} onClick={onSave}>
          {saving ? 'Salvando tema...' : 'Salvar tema'}
        </Button>
      </div>
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label style={fieldLabelStyle}>
      {label}
      <span style={colorFieldControlStyle}>
        <input
          type="color"
          value={toColorInputValue(value)}
          onChange={(event) => onChange(event.target.value)}
          aria-label={`${label} no seletor de cor`}
          style={colorInputStyle}
        />
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-label={`${label} em hexadecimal`}
          spellCheck={false}
          style={colorTextInputStyle}
        />
      </span>
    </label>
  );
}

function toColorInputValue(value: string): string {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : '#000000';
}

function ThemeSurfacePreview({ draft, editorColors }: { draft: ThemeDraft; editorColors: Record<string, string> }) {
  const texture = textureBackground(draft);
  const imageBackground = draft.backgroundImage.trim()
    ? `linear-gradient(color-mix(in oklab, ${draft.background} 82%, transparent), color-mix(in oklab, ${draft.background} 82%, transparent)), url("${draft.backgroundImage.trim()}")`
    : undefined;

  return (
    <div
      style={{
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
        overflow: 'hidden',
        minWidth: 0,
        backgroundColor: draft.background,
        backgroundImage: [texture, imageBackground].filter(Boolean).join(', ') || undefined,
        backgroundSize: [texture ? texture.size : null, imageBackground ? draft.backgroundFit : null].filter(Boolean).join(', ') || undefined,
        color: draft.foreground,
      }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(58px, 76px) minmax(0, 1fr)', minHeight: 156, minWidth: 0 }}>
        <div style={{ background: colorMix(draft.background, draft.panel, 0.45), borderRight: `1px solid ${draft.border}`, padding: 10 }}>
          <div style={{ height: 8, borderRadius: 4, background: draft.accent, marginBottom: 10 }} />
          <div style={{ height: 6, borderRadius: 3, background: draft.foreground, opacity: 0.62, marginBottom: 6 }} />
          <div style={{ height: 6, borderRadius: 3, background: draft.foreground, opacity: 0.38, width: '72%' }} />
        </div>
        <div style={{ padding: 12, minWidth: 0 }}>
          <div style={{ background: draft.panel, border: `1px solid ${draft.border}`, borderRadius: 8, overflow: 'hidden' }}>
            <div
              style={{ height: 24, display: 'flex', alignItems: 'center', gap: 6, padding: '0 8px', borderBottom: `1px solid ${draft.border}`, minWidth: 0 }}
            >
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: draft.accent }} />
              <span style={{ fontSize: 11, color: draft.foreground, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>theme.ts</span>
            </div>
            <div
              className="lk-mono"
              style={{ background: editorColors['editor.background'], color: editorColors['editor.foreground'], fontSize: 11, padding: 10, overflow: 'hidden' }}
            >
              <CodeLine n="1" text="const theme = {" muted={draft.foreground} />
              <div style={{ display: 'grid', gridTemplateColumns: '22px 1fr', background: editorColors['editor.lineHighlightBackground'] }}>
                <span style={{ color: colorMix(draft.background, draft.foreground, 0.44), textAlign: 'right', paddingRight: 8 }}>2</span>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  <span style={{ color: draft.accent }}>background</span>: "{draft.background}",
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '22px 1fr' }}>
                <span style={{ color: colorMix(draft.background, draft.foreground, 0.44), textAlign: 'right', paddingRight: 8 }}>3</span>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  <span style={{ background: editorColors['editor.selectionBackground'], color: draft.foreground }}>editor highlights</span>
                  <span style={{ color: editorColors['editorCursor.foreground'] }}> |</span>
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '22px 1fr' }}>
                <span style={{ color: colorMix(draft.background, draft.foreground, 0.44), textAlign: 'right', paddingRight: 8 }}>4</span>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  match: <span style={{ background: editorColors['editor.findMatchBackground'], color: draft.background }}>texture</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function CodeLine({ n, text, muted }: { n: string; text: string; muted: string }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '22px 1fr' }}>
      <span style={{ color: muted, opacity: 0.44, textAlign: 'right', paddingRight: 8 }}>{n}</span>
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{text}</span>
    </div>
  );
}

function textureBackground(draft: ThemeDraft): { image: string; size: string; toString(): string } | null {
  const color = `color-mix(in oklab, ${draft.foreground} ${Math.round(draft.textureOpacity * 100)}%, transparent)`;
  if (draft.texture === 'grid') {
    return {
      image: `linear-gradient(${color} 1px, transparent 1px), linear-gradient(90deg, ${color} 1px, transparent 1px)`,
      size: '18px 18px',
      toString() {
        return this.image;
      },
    };
  }
  if (draft.texture === 'dots') {
    return {
      image: `radial-gradient(circle at 1px 1px, ${color} 1px, transparent 0)`,
      size: '16px 16px',
      toString() {
        return this.image;
      },
    };
  }
  if (draft.texture === 'diagonal') {
    return {
      image: `repeating-linear-gradient(135deg, ${color} 0 1px, transparent 1px 10px)`,
      size: '20px 20px',
      toString() {
        return this.image;
      },
    };
  }
  return null;
}

function colorMix(base: string, target: string, amount: number): string {
  return `color-mix(in oklab, ${base} ${Math.round((1 - amount) * 100)}%, ${target})`;
}

function SmallMutedText({ children, role }: { children: ReactNode; role?: 'status' | 'note' }) {
  return (
    <div role={role} style={{ fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
      {children}
    </div>
  );
}
