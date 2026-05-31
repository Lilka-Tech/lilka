// @ts-nocheck
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import type { ColorThemeManifest, IconThemeManifest } from '@/server/shared/schemas/appearance-schemas';
import { createThemeDraft, sourceLabel, type ThemeDraft, themeDraftFromLocal, themeDraftToArtifact } from './appearanceView.mappers';
import { useAppearanceIcons } from './useAppearanceIcons';
import { useAppearanceThemes } from './useAppearanceThemes';

type AppearanceTabId = 'themes' | 'icons';

interface AppearanceTab {
  id: AppearanceTabId;
  label: string;
  icon: IconName;
}

const TABS: readonly AppearanceTab[] = [
  { id: 'themes', label: 'Temas', icon: 'Settings' },
  { id: 'icons', label: 'Ícones', icon: 'File' },
];

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const headerStyle: CSSProperties = {
  padding: '18px 22px 14px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
};

const tabButtonStyle: CSSProperties = {
  height: 32,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  padding: '0 10px',
  border: 0,
  borderRadius: 8,
  fontSize: 12.5,
  fontWeight: 500,
  fontFamily: 'var(--lk-ff)',
  cursor: 'pointer',
};

const panelStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-panel)',
};

const responsiveManagerGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
  gap: 16,
  alignItems: 'start',
  minWidth: 0,
};

const fieldLabelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
};

const inputStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  height: 30,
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
  padding: 2,
  cursor: 'pointer',
};

export function AppearanceView() {
  const [tab, setTab] = useState<AppearanceTabId>('themes');
  const tabRefs = useRef<Map<AppearanceTabId, HTMLButtonElement>>(new Map());

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentId: AppearanceTabId) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const currentIndex = TABS.findIndex((item) => item.id === currentId);
    const nextIndex = event.key === 'ArrowRight' ? (currentIndex + 1) % TABS.length : (currentIndex - 1 + TABS.length) % TABS.length;
    const nextId = TABS[nextIndex].id;
    setTab(nextId);
    tabRefs.current.get(nextId)?.focus();
  };

  return (
    <section style={rootStyle} aria-label="Aparência do Console">
      <header style={headerStyle}>
        <Icon name="Settings" size="md" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 650 }}>Aparência</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Temas de cor e iconografia para Code e Cowork.</div>
        </div>
      </header>

      <div
        style={{ padding: '12px 22px 0', display: 'flex', gap: 4, borderBottom: '1px solid var(--lk-border)' }}
        role="tablist"
        aria-label="Seções de aparência"
      >
        {TABS.map((item) => {
          const active = item.id === tab;
          const tabId = `appearance-tab-${item.id}`;
          const panelId = `appearance-panel-${item.id}`;
          return (
            <button
              key={item.id}
              ref={(el) => {
                if (el) tabRefs.current.set(item.id, el);
                else tabRefs.current.delete(item.id);
              }}
              id={tabId}
              type="button"
              role="tab"
              onClick={() => setTab(item.id)}
              onKeyDown={(event) => handleTabKeyDown(event, item.id)}
              aria-controls={panelId}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              style={{
                ...tabButtonStyle,
                background: active ? 'var(--lk-panel)' : 'transparent',
                color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                marginBottom: 10,
              }}
            >
              <Icon name={item.icon} size="sm" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div
        id={`appearance-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`appearance-tab-${tab}`}
        style={{ flex: 1, minHeight: 0, overflow: 'auto', overflowX: 'hidden', padding: 22 }}
      >
        {tab === 'themes' ? <ThemeManager /> : null}
        {tab === 'icons' ? <IconThemeManager /> : null}
      </div>
    </section>
  );
}

function ThemeManager() {
  const { activeThemeId, availableThemes, busy, errorMessage, isLoading, localThemes, message, removeTheme, saveTheme, selectTheme } = useAppearanceThemes();
  const selectedTheme = useMemo(() => localThemes.find((theme) => theme.id === activeThemeId) ?? localThemes[0] ?? null, [activeThemeId, localThemes]);
  const [draft, setDraft] = useState<ThemeDraft>(() => (selectedTheme ? themeDraftFromLocal(selectedTheme) : createThemeDraft()));

  useEffect(() => {
    setDraft(selectedTheme ? themeDraftFromLocal(selectedTheme) : createThemeDraft());
  }, [selectedTheme]);

  const handleSaveTheme = async () => {
    const savedTheme = await saveTheme(draft);
    if (savedTheme) setDraft(themeDraftFromLocal(savedTheme));
  };

  return (
    <div style={responsiveManagerGridStyle}>
      <div style={{ ...panelStyle, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <PanelHeader icon="Settings" title="Temas disponíveis" meta={`${availableThemes.length} itens`} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10 }}>
          <InlineStatus error={errorMessage} message={message} />
          {availableThemes.map((theme) => (
            <ThemeListItem
              key={theme.id}
              theme={theme}
              active={Boolean(activeThemeId && theme.id === activeThemeId)}
              editable={false}
              onEdit={() => undefined}
              onSelect={selectTheme}
              onRemove={removeTheme}
              disabled={busy}
            />
          ))}
          {isLoading ? <SmallMutedText>Carregando temas...</SmallMutedText> : null}
        </div>
      </div>

      <ThemeSurfaceEditor
        draft={draft}
        busy={busy}
        onChange={setDraft}
        onSave={() => void handleSaveTheme()}
        sourceName={selectedTheme?.name ?? 'Tema custom'}
      />
    </div>
  );
}

function IconThemeManager() {
  const { activeIconThemeId, availableIconThemes, busy, errorMessage, isLoading, message, removeIconTheme, selectIconTheme } = useAppearanceIcons();

  return (
    <div style={responsiveManagerGridStyle}>
      <div style={{ ...panelStyle, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <PanelHeader icon="File" title="Ícones disponíveis" meta={`${availableIconThemes.length} itens`} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10 }}>
          <InlineStatus error={errorMessage} message={message} />
          {availableIconThemes.map((theme) => (
            <IconThemeListItem
              key={theme.id}
              theme={theme}
              activeCode={Boolean(activeIconThemeId && theme.id === activeIconThemeId)}
              activeCowork={Boolean(activeIconThemeId && theme.id === activeIconThemeId)}
              activeDefault={Boolean(activeIconThemeId && theme.id === activeIconThemeId)}
              editable={false}
              onEdit={() => undefined}
              onSelect={selectIconTheme}
              onRemove={removeIconTheme}
              disabled={busy}
            />
          ))}
          {isLoading ? <SmallMutedText>Carregando ícones...</SmallMutedText> : null}
        </div>
      </div>
    </div>
  );
}

function PanelHeader({ icon, title, meta }: { icon: IconName; title: string; meta?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderBottom: '1px solid var(--lk-border)' }}>
      <Icon name={icon} size="sm" />
      <div style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 650 }}>{title}</div>
      {meta ? <Chip>{meta}</Chip> : null}
    </div>
  );
}

function ThemeListItem({
  theme,
  active,
  editable,
  onEdit,
  onSelect,
  onRemove,
  disabled,
}: {
  theme: ColorThemeManifest;
  active: boolean;
  editable: boolean;
  onEdit: () => void;
  onSelect: (themeId: string) => void;
  onRemove: (themeId: string) => void;
  disabled?: boolean;
}) {
  return (
    <div style={{ border: '1px solid var(--lk-border)', borderRadius: 8, background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)', padding: 10 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <ThemePreview theme={theme} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{theme.label}</div>
          <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {sourceLabel(theme.sourceExtensionId)}
          </div>
        </div>
        {active ? <Chip tone="ok">ativo</Chip> : null}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 8 }}>
        {editable ? (
          <Button size="sm" variant="ghost" onClick={onEdit}>
            Editar
          </Button>
        ) : null}
        {!active ? (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void onRemove(theme.id)} leftIcon={<Icon name="Trash" size="sm" />}>
            Desinstalar
          </Button>
        ) : null}
        <Button size="sm" variant={active ? 'default' : 'primary'} disabled={disabled || active} onClick={() => onSelect(theme.id)}>
          {active ? 'Selecionado' : 'Selecionar'}
        </Button>
      </div>
    </div>
  );
}

function IconThemeListItem({
  theme,
  activeCode,
  activeCowork,
  activeDefault,
  editable,
  onEdit,
  onSelect,
  onRemove,
  disabled,
}: {
  theme: IconThemeManifest;
  activeCode: boolean;
  activeCowork: boolean;
  activeDefault: boolean;
  editable: boolean;
  onEdit: () => void;
  onSelect: (themeId: string) => void;
  onRemove: (themeId: string) => void;
  disabled?: boolean;
}) {
  const active = activeCode || activeCowork || activeDefault;
  return (
    <div style={{ border: '1px solid var(--lk-border)', borderRadius: 8, background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)', padding: 10 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <Icon name="File" size="sm" style={{ color: 'var(--lk-accent)' }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{theme.label}</div>
          <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {sourceLabel(theme.sourceExtensionId)}
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 8 }}>
        {activeCode ? <Chip tone="ok">Code</Chip> : null}
        {activeCowork ? <Chip tone="ok">Cowork</Chip> : null}
        {!activeCode && !activeCowork && activeDefault ? <Chip tone="ok">default</Chip> : null}
        {theme.capabilities?.font ? <Chip>font</Chip> : null}
        {theme.capabilities?.svg ? <Chip>svg</Chip> : null}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 8 }}>
        {editable ? (
          <Button size="sm" variant="ghost" onClick={onEdit}>
            Editar
          </Button>
        ) : null}
        {!active ? (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void onRemove(theme.id)} leftIcon={<Icon name="Trash" size="sm" />}>
            Desinstalar
          </Button>
        ) : null}
        <Button size="sm" variant={active ? 'default' : 'primary'} disabled={disabled} onClick={() => onSelect(theme.id)}>
          Aplicar
        </Button>
      </div>
    </div>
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

function ThemeSurfaceEditor({
  draft,
  busy,
  onChange,
  onSave,
  sourceName,
}: {
  draft: ThemeDraft;
  busy: boolean;
  onChange: (draft: ThemeDraft) => void;
  onSave: () => void;
  sourceName: string;
}) {
  const artifact = useMemo(() => themeDraftToArtifact(draft), [draft]);
  const editorColors = artifact.editor.colors as Record<string, string>;
  const update = <Key extends keyof ThemeDraft>(key: Key, value: ThemeDraft[Key]) => onChange({ ...draft, [key]: value });

  return (
    <div style={{ ...panelStyle, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <PanelHeader icon="Settings" title="Editor visual" meta={sourceName} />
      <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 138px), 1fr))', gap: 10 }}>
          <label style={fieldLabelStyle}>
            Nome
            <input value={draft.name} onChange={(event) => update('name', event.target.value)} style={inputStyle} />
          </label>
          <label style={fieldLabelStyle}>
            Versão
            <input value={draft.semver} onChange={(event) => update('semver', event.target.value)} style={inputStyle} />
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
          <input value={draft.description} onChange={(event) => update('description', event.target.value)} style={inputStyle} />
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 138px), 1fr))', gap: 10 }}>
          <ColorField label="Background" value={draft.background} onChange={(value) => update('background', value)} />
          <ColorField label="Panel" value={draft.panel} onChange={(value) => update('panel', value)} />
          <ColorField label="Texto" value={draft.foreground} onChange={(value) => update('foreground', value)} />
          <ColorField label="Accent" value={draft.accent} onChange={(value) => update('accent', value)} />
          <ColorField label="Borda" value={draft.border} onChange={(value) => update('border', value)} />
          <label style={fieldLabelStyle}>
            Fit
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
          Imagem
          <input
            value={draft.backgroundImage}
            onChange={(event) => update('backgroundImage', event.target.value)}
            placeholder="https://..."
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
              style={{ width: '100%' }}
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

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} disabled={busy} onClick={onSave}>
            Salvar tema
          </Button>
        </div>
      </div>
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label style={fieldLabelStyle}>
      {label}
      <input type="color" value={value} onChange={(event) => onChange(event.target.value)} style={colorInputStyle} />
    </label>
  );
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
        background: draft.background,
        backgroundImage: [texture, imageBackground].filter(Boolean).join(', ') || undefined,
        backgroundSize: [texture ? texture.size : null, imageBackground ? draft.backgroundFit : null].filter(Boolean).join(', ') || undefined,
        color: draft.foreground,
      }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr', minHeight: 156 }}>
        <div style={{ background: colorMix(draft.background, draft.panel, 0.45), borderRight: `1px solid ${draft.border}`, padding: 10 }}>
          <div style={{ height: 8, borderRadius: 4, background: draft.accent, marginBottom: 10 }} />
          <div style={{ height: 6, borderRadius: 3, background: draft.foreground, opacity: 0.62, marginBottom: 6 }} />
          <div style={{ height: 6, borderRadius: 3, background: draft.foreground, opacity: 0.38, width: '72%' }} />
        </div>
        <div style={{ padding: 12 }}>
          <div style={{ background: draft.panel, border: `1px solid ${draft.border}`, borderRadius: 8, overflow: 'hidden' }}>
            <div style={{ height: 24, display: 'flex', alignItems: 'center', gap: 6, padding: '0 8px', borderBottom: `1px solid ${draft.border}` }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: draft.accent }} />
              <span style={{ fontSize: 11, color: draft.foreground }}>theme.ts</span>
            </div>
            <div
              className="lk-mono"
              style={{ background: editorColors['editor.background'], color: editorColors['editor.foreground'], fontSize: 11, padding: 10 }}
            >
              <CodeLine n="1" text="const theme = {" muted={draft.foreground} />
              <div style={{ display: 'grid', gridTemplateColumns: '22px 1fr', background: editorColors['editor.lineHighlightBackground'] }}>
                <span style={{ color: colorMix(draft.background, draft.foreground, 0.44), textAlign: 'right', paddingRight: 8 }}>2</span>
                <span>
                  <span style={{ color: draft.accent }}>background</span>: "{draft.background}",
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '22px 1fr' }}>
                <span style={{ color: colorMix(draft.background, draft.foreground, 0.44), textAlign: 'right', paddingRight: 8 }}>3</span>
                <span>
                  <span style={{ background: editorColors['editor.selectionBackground'], color: draft.foreground }}>editor highlights</span>
                  <span style={{ color: editorColors['editorCursor.foreground'] }}> |</span>
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '22px 1fr' }}>
                <span style={{ color: colorMix(draft.background, draft.foreground, 0.44), textAlign: 'right', paddingRight: 8 }}>4</span>
                <span>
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
      <span>{text}</span>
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

function InlineStatus({ error, message }: { error: string | null; message: string | null }) {
  if (!error && !message) return null;
  return <div style={{ fontSize: 12, color: error ? 'var(--lk-err)' : 'var(--lk-ok)' }}>{error ?? message}</div>;
}

function SmallMutedText({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{children}</div>;
}
