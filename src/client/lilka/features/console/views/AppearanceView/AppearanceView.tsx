import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card, CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { consolePanelContentStyle, consolePanelStyle, consoleTabSectionsCss, consoleViewRootStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import type { ColorThemeManifest, IconThemeManifest } from '@/server/shared/schemas/appearance-schemas';
import { NATIVE_ICON_NAMES, NATIVE_THEME_NAMES } from '@/server/shared/types/appearance-native-names';
import { MarketplacePublishDialog } from '../MarketView/MarketplacePublishDialog';
import styles from './AppearanceView.module.css';
import { createThemeDraft, sourceLabel, type ThemeDraft, themeDraftFromLocal, themeDraftToArtifact } from './appearanceView.mappers';
import { useAppearanceIcons } from './useAppearanceIcons';
import { useAppearanceThemes } from './useAppearanceThemes';

type AppearanceTabId = 'themes' | 'icons';

const TABS: TopBarTabDef[] = [
  { id: 'themes', label: 'Themes', icon: 'Settings' },
  { id: 'icons', label: 'Icons', icon: 'File' },
];

export function AppearanceView() {
  const [tab, setTab] = useState<AppearanceTabId>('themes');

  return (
    <section style={consoleViewRootStyle} aria-label={uiText('aria.appearance')}>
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

function RouterAddThemeMarketplaceButton() {
  const navigate = useNavigate();
  return (
    <Button
      variant="default"
      leftIcon={<Icon name="Plus" size="sm" />}
      aria-label={uiText('console.add.theme.marketplace.aria')}
      onClick={() => navigate(projectsHubPath('marketplace', 'theme'))}
    >
      {uiText('console.add.theme.marketplace')}
    </Button>
  );
}

function AddThemeMarketplaceButton() {
  const inRouter = useInRouterContext();
  if (inRouter) return <RouterAddThemeMarketplaceButton />;
  return (
    <Button variant="default" leftIcon={<Icon name="Plus" size="sm" />} aria-label={uiText('console.add.theme.marketplace.aria')}>
      {uiText('console.add.theme.marketplace')}
    </Button>
  );
}

export function ThemeManager() {
  const { clearError, activeThemeId, availableThemes, busy, errorMessage, isLoading, localThemes, message, removeTheme, saveTheme, selectTheme } =
    useAppearanceThemes();
  const [draft, setDraft] = useState<ThemeDraft>(() => createThemeDraft());
  const [editing, setEditing] = useState(false);
  const editorRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (editing) {
      editorRef.current?.scrollIntoView({ block: 'nearest' });
      editorRef.current?.querySelector<HTMLElement>('input, textarea, button')?.focus();
    }
  }, [editing]);
  const [publishing, setPublishing] = useState<{ id: string; name: string; description: string; semver: string } | null>(null);
  const hasThemes = availableThemes.length > 0;
  const [pendingRemove, setPendingRemove] = useState<{ id: string; name: string } | null>(null);
  const handleSaveTheme = async () => {
    const savedTheme = await saveTheme(draft);
    if (savedTheme) setDraft(themeDraftFromLocal(savedTheme));
  };

  return (
    <div className={styles.manager}>
      <Card
        title={uiText('console.available.themes.e6e09c')}
        subtitle={uiText('console.installed.items.025314', { value0: availableThemes.length })}
        right={<Chip>{availableThemes.length}</Chip>}
        pad={false}
      >
        <div className={styles.listBody}>
          <Inline gap={8} wrap>
            <Button
              variant="primary"
              onClick={() => {
                setDraft(createThemeDraft());
                clearError();
                setEditing(true);
              }}
            >
              {uiText('console.create.theme.c4f516')}
            </Button>
            <AddThemeMarketplaceButton />
          </Inline>
          {errorMessage ? (
            <InlineStatus tone="error" icon="X" compact>
              {uiText('console.could.not.update.appearance.435069')} {errorMessage}
            </InlineStatus>
          ) : message ? (
            <InlineStatus tone="success" icon="Check" compact>
              {message}
            </InlineStatus>
          ) : null}
          {isLoading ? <SmallMutedText role="status">{uiText('console.loading.saved.themes.bbee4c')}</SmallMutedText> : null}
          {!isLoading && !hasThemes ? (
            <EmptyState
              icon="Settings"
              title={uiText('console.no.themes.installed.bcff50')}
              description={uiText('console.use.create.theme.to.create.a.local.theme.installed.b008c3')}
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
              searchPlaceholder={uiText('console.search.themes.c7bd4e')}
              ariaLabel={uiText('console.available.themes.e6e09c')}
            />
          ) : null}
        </div>
      </Card>

      {editing && (
        <section ref={editorRef} aria-label={uiText('harness.implementation.ui.27')}>
          <Card title={draft.id ? uiText('console.edit.theme.98b4f5') : uiText('console.create.theme.c4f516')} pad>
            <ThemeSurfaceEditorBody draft={draft} busy={busy} onChange={setDraft} onSave={() => void handleSaveTheme()} saving={busy} />
            <Button variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
              {uiText('console.close.editor.7ffecd')}
            </Button>
          </Card>
        </section>
      )}
      {publishing && <MarketplacePublishDialog initialTheme={publishing} onClose={() => setPublishing(null)} />}
      <ConfirmDialog
        isOpen={Boolean(pendingRemove)}
        title={uiText('console.remove.theme.4f84ae')}
        message={pendingRemove ? uiText('console.remove.from.this.device.projects.remain.available.you.a09236', { value0: pendingRemove.name }) : ''}
        confirmLabel={uiText('console.remove.theme.4f84ae')}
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
    <div className={styles.manager}>
      <CollapsibleCard
        defaultExpanded={false}
        title={uiText('console.available.icons.4953f6')}
        subtitle={uiText('console.installed.packages.9b0eee', { value0: availableIconThemes.length })}
        right={<Chip>{availableIconThemes.length}</Chip>}
      >
        <div className={styles.listBody}>
          {errorMessage ? (
            <InlineStatus tone="error" icon="X" compact>
              {uiText('console.could.not.update.appearance.435069')} {errorMessage}
            </InlineStatus>
          ) : message ? (
            <InlineStatus tone="success" icon="Check" compact>
              {message}
            </InlineStatus>
          ) : null}
          {isLoading ? <SmallMutedText role="status">{uiText('console.loading.icon.themes.f4d80d')}</SmallMutedText> : null}
          {!isLoading && !hasIconThemes ? (
            <EmptyState
              icon="File"
              title={uiText('console.no.icon.themes.installed.bf7bc9')}
              description={uiText('console.install.or.add.an.icon.pack.to.use.in.aac09c')}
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
              searchPlaceholder={uiText('console.search.icon.packs.ea11ad')}
              ariaLabel={uiText('console.available.icons.4953f6')}
            />
          ) : null}
        </div>
      </CollapsibleCard>
      <ConfirmDialog
        isOpen={Boolean(pendingRemove)}
        title={uiText('console.remove.icon.pack.5c8806')}
        message={pendingRemove ? uiText('console.remove.from.this.device.projects.remain.available.you.a09236', { value0: pendingRemove.name }) : ''}
        confirmLabel={uiText('console.remove.icon.pack.5c8806')}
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
        {active ? <Chip tone="ok">{uiText('components.active.4d5335')}</Chip> : null}
        {NATIVE_THEME_NAMES.some((name) => name === theme.label) ? <Chip>{uiText('components.native.fffb17')}</Chip> : null}
      </>
    ),
    footer: (
      <div className={styles.actionRow}>
        {!NATIVE_THEME_NAMES.some((name) => name === theme.label) && (
          <>
            <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onEdit(theme.id)}>
              {uiText('chat.edit.2b5f23')}
            </Button>
            <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onPublish(theme.id)}>
              {uiText('components.publish.to.marketplace.aeb411')}
            </Button>
          </>
        )}
        {!active && !NATIVE_THEME_NAMES.some((name) => name === theme.label) ? (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void onRemove(theme.id)} leftIcon={<Icon name="Trash" size="sm" />}>
            {uiText('chat.remove.4bd4ea')}
          </Button>
        ) : null}
        <Button size="sm" variant={active ? 'default' : 'primary'} disabled={disabled || active} onClick={() => onSelect(theme.id)}>
          {disabled && !active ? uiText('components.applying.4a4306') : active ? uiText('components.selected.995a3d') : uiText('components.apply.theme.8802da')}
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
        {active ? <Chip tone="ok">{uiText('components.active.4d5335')}</Chip> : null}
        {NATIVE_ICON_NAMES.some((name) => name === theme.label) ? <Chip>{uiText('components.native.fffb17')}</Chip> : null}
        {theme.capabilities?.font ? <Chip>font</Chip> : null}
        {theme.capabilities?.svg ? <Chip>svg</Chip> : null}
      </>
    ),
    footer: (
      <div className={styles.actionRowFull}>
        {renameForm ||
          (!NATIVE_ICON_NAMES.some((name) => name === theme.label) ? (
            <Button size="sm" variant="ghost" disabled={disabled} onClick={onRename}>
              {uiText('components.rename.5f9fc7')}
            </Button>
          ) : null)}
        {!active && !NATIVE_ICON_NAMES.some((name) => name === theme.label) ? (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void onRemove(theme.id)} leftIcon={<Icon name="Trash" size="sm" />}>
            {uiText('chat.remove.4bd4ea')}
          </Button>
        ) : null}
        <Button size="sm" variant={active ? 'default' : 'primary'} disabled={disabled || active} onClick={() => onSelect(theme.id)}>
          {disabled && !active ? uiText('components.applying.4a4306') : active ? uiText('components.selected.995a3d') : uiText('console.apply.icons.a82303')}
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
      className={styles.renameForm}
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && !busy) onSave(name.trim());
      }}
    >
      <label className={styles.fieldLabelGrid}>
        {uiText('console.new.icon.pack.name.a9aa9b')}
        <input autoFocus maxLength={120} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
      </label>
      {errorMessage ? (
        <Text role="alert" as="p" tone="err" className={styles.renameError}>
          {errorMessage}
        </Text>
      ) : null}
      <div className={styles.actionRow}>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          {uiText('components.cancel.c111e0')}
        </Button>
        <Button type="submit" size="sm" disabled={busy || !name.trim()}>
          {busy ? uiText('common.saving') : uiText('console.save.name.a89224')}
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
    <div className={styles.themePreview} style={{ background: bg }}>
      <div className={styles.themePreviewBar} style={{ background: accent }} />
      <div className={styles.themePreviewRow}>
        <span className={styles.themePreviewLine} style={{ background: fg }} />
        <span className={styles.themePreviewLineAccent} style={{ background: accent }} />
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
    <Stack gap={20}>
      <div className={styles.helperText}>{uiText('console.edit.the.local.theme.to.save.for.code.and.c7af17')}</div>
      <div className={styles.fieldGrid}>
        <label className={styles.fieldLabel}>
          {uiText('console.theme.name.d1d3b9')}
          <input value={draft.name} onChange={(event) => update('name', event.target.value)} placeholder="One Dark Modern" />
        </label>
        <label className={styles.fieldLabel}>
          {uiText('console.version.eb428e')}
          <input value={draft.semver} onChange={(event) => update('semver', event.target.value)} placeholder="1.0.0" />
        </label>
        <label className={styles.fieldLabel}>
          {uiText('components.mode.0efb19')}
          <select
            className="lk-select lk-control-compact"
            value={draft.modeHint}
            onChange={(event) => update('modeHint', event.target.value as ThemeDraft['modeHint'])}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </label>
      </div>

      <label className={styles.fieldLabel}>
        {uiText('components.description.469768')}
        <input
          value={draft.description}
          onChange={(event) => update('description', event.target.value)}
          placeholder={uiText('components.recommended.use.or.theme.source.095038')}
        />
      </label>

      <div className={styles.fieldGrid}>
        <ColorField label={uiText('components.background.159a83')} value={draft.background} onChange={(value) => update('background', value)} />
        <ColorField label="Panel" value={draft.panel} onChange={(value) => update('panel', value)} />
        <ColorField label={uiText('components.text.6eeba6')} value={draft.foreground} onChange={(value) => update('foreground', value)} />
        <ColorField label="Accent" value={draft.accent} onChange={(value) => update('accent', value)} />
        <ColorField label={uiText('components.border.b903e2')} value={draft.border} onChange={(value) => update('border', value)} />
        <label className={styles.fieldLabel}>
          {uiText('components.image.fit.b28f16')}
          <select
            className="lk-select lk-control-compact"
            value={draft.backgroundFit}
            onChange={(event) => update('backgroundFit', event.target.value as ThemeDraft['backgroundFit'])}
          >
            <option value="cover">Cover</option>
            <option value="contain">Contain</option>
            <option value="auto">Auto</option>
          </select>
        </label>
      </div>

      <label className={styles.fieldLabel}>
        {uiText('components.background.image.167b6f')}
        <input value={draft.backgroundImage} onChange={(event) => update('backgroundImage', event.target.value)} placeholder="https://host/imagem.png" />
      </label>

      <div className={styles.fieldGrid}>
        <label className={styles.fieldLabel}>
          {uiText('components.texture.fa191d')}
          <select
            className="lk-select lk-control-compact"
            value={draft.texture}
            onChange={(event) => update('texture', event.target.value as ThemeDraft['texture'])}
          >
            <option value="none">{uiText('console.none.761716')}</option>
            <option value="grid">Grid</option>
            <option value="dots">Dots</option>
            <option value="diagonal">Diagonal</option>
          </select>
        </label>
        <label className={styles.fieldLabel}>
          {uiText('components.opacity.7c0996')}
          <input
            type="range"
            min={0}
            max={0.6}
            step={0.02}
            value={draft.textureOpacity}
            onChange={(event) => update('textureOpacity', Number(event.target.value))}
            className={styles.rangeInput}
          />
        </label>
      </div>

      <div className={styles.fieldGrid}>
        <ColorField label={uiText('console.selection.9e6cea')} value={draft.editorSelection} onChange={(value) => update('editorSelection', value)} />
        <ColorField
          label={uiText('components.active.line.c75a4a')}
          value={draft.editorLineHighlight}
          onChange={(value) => update('editorLineHighlight', value)}
        />
        <ColorField label="Cursor" value={draft.editorCursor} onChange={(value) => update('editorCursor', value)} />
        <ColorField label={uiText('components.search.670e4a')} value={draft.editorSearchMatch} onChange={(value) => update('editorSearchMatch', value)} />
      </div>

      <ThemeSurfacePreview draft={draft} editorColors={editorColors} />

      <Inline justify="between" gap={10} align="center" wrap>
        {!draft.name.trim() || !draft.semver.trim() ? (
          <SmallMutedText>{uiText('console.enter.a.name.and.version.before.saving.e080d6')}</SmallMutedText>
        ) : (
          <span />
        )}
        <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} disabled={!canSave} onClick={onSave}>
          {saving ? uiText('components.saving.theme.9adc8a') : uiText('console.save.theme.08191e')}
        </Button>
      </Inline>
    </Stack>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className={styles.fieldLabel}>
      {label}
      <span className={styles.colorFieldControl}>
        <input
          type="color"
          value={toColorInputValue(value)}
          onChange={(event) => onChange(event.target.value)}
          aria-label={uiText('console.in.color.picker.00e862', { value0: label })}
          className={styles.colorInput}
        />
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-label={uiText('console.as.hexadecimal.22c594', { value0: label })}
          spellCheck={false}
          className={styles.colorTextInput}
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
      className={styles.previewSurface}
      style={{
        backgroundColor: draft.background,
        backgroundImage: [texture, imageBackground].filter(Boolean).join(', ') || undefined,
        backgroundSize: [texture ? texture.size : null, imageBackground ? draft.backgroundFit : null].filter(Boolean).join(', ') || undefined,
        color: draft.foreground,
      }}
    >
      <div className={styles.previewGrid}>
        <div className={styles.previewSidebar} style={{ background: colorMix(draft.background, draft.panel, 0.45), borderRight: `1px solid ${draft.border}` }}>
          <div className={styles.previewAccentBar} style={{ background: draft.accent }} />
          <div className={styles.previewFgBar} style={{ background: draft.foreground }} />
          <div className={styles.previewFgBarShort} style={{ background: draft.foreground }} />
        </div>
        <div className={styles.previewMain}>
          <div className={styles.previewPanel} style={{ background: draft.panel, border: `1px solid ${draft.border}` }}>
            <div className={styles.previewHeader} style={{ borderBottom: `1px solid ${draft.border}` }}>
              <span className={styles.previewDot} style={{ background: draft.accent }} />
              <Text
                as="span"
                size={11}
                className={styles.previewFileName}
                style={{
                  color: draft.foreground,
                }}
              >
                theme.ts
              </Text>
            </div>
            <Text
              className={`lk-mono ${styles.previewCode}`}
              as="div"
              size={11}
              style={{
                background: editorColors['editor.background'],
                color: editorColors['editor.foreground'],
              }}
            >
              <CodeLine n="1" text="const theme = {" muted={draft.foreground} />
              <div className={styles.codeRow} style={{ background: editorColors['editor.lineHighlightBackground'] }}>
                <span className={styles.codeLineNumber} style={{ color: colorMix(draft.background, draft.foreground, 0.44) }}>
                  2
                </span>
                <span className={styles.codeLineText}>
                  <span style={{ color: draft.accent }}>background</span>: "{draft.background}",
                </span>
              </div>
              <div className={styles.codeRow}>
                <span className={styles.codeLineNumber} style={{ color: colorMix(draft.background, draft.foreground, 0.44) }}>
                  3
                </span>
                <span className={styles.codeLineText}>
                  <span style={{ background: editorColors['editor.selectionBackground'], color: draft.foreground }}>editor highlights</span>
                  <span style={{ color: editorColors['editorCursor.foreground'] }}> |</span>
                </span>
              </div>
              <div className={styles.codeRow}>
                <span className={styles.codeLineNumber} style={{ color: colorMix(draft.background, draft.foreground, 0.44) }}>
                  4
                </span>
                <span className={styles.codeLineText}>
                  match: <span style={{ background: editorColors['editor.findMatchBackground'], color: draft.background }}>texture</span>
                </span>
              </div>
            </Text>
          </div>
        </div>
      </div>
    </div>
  );
}

function CodeLine({ n, text, muted }: { n: string; text: string; muted: string }) {
  return (
    <div className={styles.codeRow}>
      <span className={`${styles.codeLineNumber} ${styles.codeLineNumberFaded}`} style={{ color: muted }}>
        {n}
      </span>
      <span className={styles.codeLineText}>{text}</span>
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
    <Text role={role} as="div" size={12} tone="muted" leading={1.45} className={styles.wrapAnywhere}>
      {children}
    </Text>
  );
}
