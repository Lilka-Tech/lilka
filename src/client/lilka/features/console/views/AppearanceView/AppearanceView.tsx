import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';
import type {
  AppearanceIconThemeArtifact,
  AppearanceThemeArtifact,
  ColorThemeManifest,
  IconThemeManifest,
  VsCodeIconThemeDefinition,
} from '@/server/shared/schemas/appearance-schemas';

type AppearanceTabId = 'themes' | 'icons';

type LocalTheme = AppearanceThemeArtifact & {
  id: string;
  sourceListingId: string | null;
  createdAt: string;
  updatedAt: string;
};

type LocalIconTheme = AppearanceIconThemeArtifact & {
  id: string;
  sourceListingId: string | null;
  createdAt: string;
  updatedAt: string;
};

type ThemeDraft = {
  id: string | null;
  name: string;
  description: string;
  semver: string;
  modeHint: 'dark' | 'light';
  background: string;
  panel: string;
  foreground: string;
  accent: string;
  border: string;
};

type IconRuleDraft = {
  id: string;
  value: string;
  dataUri: string;
};

type IconDraft = {
  id: string | null;
  name: string;
  description: string;
  semver: string;
  fileImage: string;
  folderImage: string;
  folderOpenImage: string;
  extensionRules: IconRuleDraft[];
  folderRules: IconRuleDraft[];
};

type IconScope = {
  code: boolean;
  cowork: boolean;
};

interface AppearanceTab {
  id: AppearanceTabId;
  label: string;
  icon: IconName;
}

const TABS: readonly AppearanceTab[] = [
  { id: 'themes', label: 'Temas', icon: 'Settings' },
  { id: 'icons', label: 'Ícones', icon: 'File' },
];

const IMAGE_MAX_BYTES = 256_000;
const SEMVER_REGEX = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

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

const labelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.4,
  fontWeight: 600,
};

const fieldStackStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  minWidth: 0,
};

const responsiveManagerGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
  gap: 16,
  alignItems: 'start',
  minWidth: 0,
};

const pickerRowStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 8,
  flexWrap: 'wrap',
};

const compactFieldGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 130px), 1fr))',
  gap: 10,
  minWidth: 0,
};

const colorGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 96px), 1fr))',
  gap: 10,
  minWidth: 0,
};

const actionRowStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  flexWrap: 'wrap',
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
  const utils = trpc.useUtils();
  const themesQuery = trpc.appearanceRouter.listThemes.useQuery();
  const availableThemesQuery = trpc.appearanceRouter.listAvailableColorThemes.useQuery();
  const settingsQuery = trpc.appearanceRouter.getAppearanceSettings.useQuery();
  const [draft, setDraft] = useState<ThemeDraft>(() => createThemeDraft());
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const invalidate = () => {
    utils.appearanceRouter.listThemes.invalidate();
    utils.appearanceRouter.listAvailableColorThemes.invalidate();
    utils.appearanceRouter.getAppearanceSettings.invalidate();
    utils.appearanceRouter.getEffectiveColorTheme.invalidate();
  };

  const createTheme = trpc.appearanceRouter.createTheme.useMutation({
    onSuccess: (theme) => {
      invalidate();
      setDraft(themeDraftFromLocal(theme));
      setMessage('Tema salvo.');
    },
  });
  const updateTheme = trpc.appearanceRouter.updateTheme.useMutation({
    onSuccess: (theme) => {
      invalidate();
      setDraft(themeDraftFromLocal(theme));
      setMessage('Tema atualizado.');
    },
  });
  const deleteTheme = trpc.appearanceRouter.deleteTheme.useMutation({
    onSuccess: () => {
      invalidate();
      setDraft(createThemeDraft());
      setMessage('Tema deletado.');
    },
  });
  const updateSettings = trpc.appearanceRouter.updateAppearanceSettings.useMutation({
    onSuccess: () => {
      invalidate();
      setMessage('Tema selecionado.');
    },
  });

  const localThemes = themesQuery.data ?? [];
  const activeThemeId = settingsQuery.data?.colorThemeId;
  const localThemeIds = useMemo(() => new Set(localThemes.map((theme) => theme.id)), [localThemes]);
  const availableThemes = useMemo(() => sortColorThemes(availableThemesQuery.data ?? []), [availableThemesQuery.data]);
  const busy = createTheme.isPending || updateTheme.isPending || deleteTheme.isPending || updateSettings.isPending;

  const save = async (selectAfterSave: boolean) => {
    setErrorMessage(null);
    setMessage(null);
    const artifact = themeDraftToArtifact(draft);
    const validationError = validateThemeArtifact(artifact);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    try {
      if (draft.id) {
        const theme = await updateTheme.mutateAsync({ id: draft.id, ...artifact });
        if (selectAfterSave) await updateSettings.mutateAsync({ colorThemeId: theme.id });
      } else {
        const theme = await createTheme.mutateAsync(artifact);
        if (selectAfterSave) await updateSettings.mutateAsync({ colorThemeId: theme.id });
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Falha ao salvar tema.');
    }
  };

  const selectTheme = async (id: string) => {
    setErrorMessage(null);
    setMessage(null);
    try {
      await updateSettings.mutateAsync({ colorThemeId: id });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Falha ao selecionar tema.');
    }
  };

  const remove = async () => {
    if (!draft.id) return;
    setErrorMessage(null);
    setMessage(null);
    try {
      await deleteTheme.mutateAsync({ id: draft.id });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Falha ao deletar tema.');
    }
  };

  return (
    <div style={responsiveManagerGridStyle}>
      <div style={{ ...panelStyle, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <PanelHeader icon="Settings" title="Temas disponíveis" meta={`${availableThemes.length} itens`} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10 }}>
          {availableThemes.map((theme) => (
            <ThemeListItem
              key={theme.id}
              theme={theme}
              active={theme.id === activeThemeId}
              editable={localThemeIds.has(theme.id)}
              onEdit={() => {
                const localTheme = localThemes.find((item) => item.id === theme.id);
                if (localTheme) setDraft(themeDraftFromLocal(localTheme));
              }}
              onSelect={() => selectTheme(theme.id)}
              disabled={busy}
            />
          ))}
          {availableThemesQuery.isLoading ? <SmallMutedText>Carregando temas...</SmallMutedText> : null}
        </div>
      </div>

      <div style={{ ...panelStyle, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <PanelHeader icon="Settings" title={draft.id ? 'Editar tema local' : 'Criar tema local'} meta={draft.id ? 'editável' : 'novo'} />
        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={pickerRowStyle}>
            <LocalThemePicker
              value={draft.id ?? ''}
              themes={localThemes}
              onChange={(id) => {
                const selected = localThemes.find((theme) => theme.id === id);
                setDraft(selected ? themeDraftFromLocal(selected) : createThemeDraft());
                setMessage(null);
                setErrorMessage(null);
              }}
            />
            <Button size="sm" onClick={() => setDraft(createThemeDraft())} leftIcon={<Icon name="Plus" size="sm" />}>
              Novo
            </Button>
          </div>

          <div style={compactFieldGridStyle}>
            <Field label="Nome">
              <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} style={inputStyle} />
            </Field>
            <Field label="Semver">
              <input value={draft.semver} onChange={(event) => setDraft({ ...draft, semver: event.target.value })} style={inputStyle} />
            </Field>
            <Field label="Modo">
              <select
                value={draft.modeHint}
                onChange={(event) => setDraft({ ...draft, modeHint: event.target.value as ThemeDraft['modeHint'] })}
                style={inputStyle}
              >
                <option value="dark">dark</option>
                <option value="light">light</option>
              </select>
            </Field>
          </div>

          <Field label="Descrição">
            <textarea
              rows={3}
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              style={{ ...inputStyle, height: 'auto', resize: 'vertical', padding: '10px 12px' }}
            />
          </Field>

          <div style={colorGridStyle}>
            <ColorField label="Fundo" value={draft.background} onChange={(value) => setDraft({ ...draft, background: value })} />
            <ColorField label="Painel" value={draft.panel} onChange={(value) => setDraft({ ...draft, panel: value })} />
            <ColorField label="Texto" value={draft.foreground} onChange={(value) => setDraft({ ...draft, foreground: value })} />
            <ColorField label="Acento" value={draft.accent} onChange={(value) => setDraft({ ...draft, accent: value })} />
            <ColorField label="Borda" value={draft.border} onChange={(value) => setDraft({ ...draft, border: value })} />
          </div>

          <div style={{ display: 'flex', alignItems: 'stretch', gap: 10, flexWrap: 'wrap' }}>
            <ThemeSwatch label="Fundo" value={draft.background} />
            <ThemeSwatch label="Painel" value={draft.panel} />
            <ThemeSwatch label="Texto" value={draft.foreground} foreground={draft.background} />
            <ThemeSwatch label="Acento" value={draft.accent} />
          </div>

          <InlineStatus error={errorMessage} message={message} />

          <div style={actionRowStyle}>
            {draft.id ? (
              <Button variant="ghost" size="sm" disabled={busy} onClick={remove} leftIcon={<Icon name="Trash" size="sm" />}>
                Deletar
              </Button>
            ) : null}
            <Button size="sm" disabled={busy} onClick={() => void save(false)}>
              Salvar
            </Button>
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void save(true)} leftIcon={<Icon name="Check" size="sm" />}>
              Salvar e selecionar
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function IconThemeManager() {
  const utils = trpc.useUtils();
  const localIconThemesQuery = trpc.appearanceRouter.listIconThemes.useQuery();
  const availableIconThemesQuery = trpc.appearanceRouter.listAvailableIconThemes.useQuery();
  const settingsQuery = trpc.appearanceRouter.getAppearanceSettings.useQuery();
  const [draft, setDraft] = useState<IconDraft>(() => createIconDraft());
  const [scope, setScope] = useState<IconScope>({ code: true, cowork: true });
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const invalidate = () => {
    utils.appearanceRouter.listIconThemes.invalidate();
    utils.appearanceRouter.listAvailableIconThemes.invalidate();
    utils.appearanceRouter.getAppearanceSettings.invalidate();
    utils.appearanceRouter.getEffectiveIconThemeForSpace.invalidate();
    utils.appearanceRouter.resolveIcons.invalidate();
  };

  const createIconTheme = trpc.appearanceRouter.createIconTheme.useMutation({
    onSuccess: (theme) => {
      invalidate();
      setDraft(iconDraftFromLocal(theme));
      setMessage('Tema de ícones salvo.');
    },
  });
  const updateIconTheme = trpc.appearanceRouter.updateIconTheme.useMutation({
    onSuccess: (theme) => {
      invalidate();
      setDraft(iconDraftFromLocal(theme));
      setMessage('Tema de ícones atualizado.');
    },
  });
  const deleteIconTheme = trpc.appearanceRouter.deleteIconTheme.useMutation({
    onSuccess: () => {
      invalidate();
      setDraft(createIconDraft());
      setMessage('Tema de ícones deletado.');
    },
  });
  const updateSettings = trpc.appearanceRouter.updateAppearanceSettings.useMutation({
    onSuccess: () => {
      invalidate();
      setMessage('Tema de ícones selecionado.');
    },
  });

  const localIconThemes = localIconThemesQuery.data ?? [];
  const localIconThemeIds = useMemo(() => new Set(localIconThemes.map((theme) => theme.id)), [localIconThemes]);
  const availableIconThemes = useMemo(() => sortIconThemes(availableIconThemesQuery.data ?? []), [availableIconThemesQuery.data]);
  const settings = settingsQuery.data;
  const defaultIconThemeId = settings?.iconThemeBySpace.default;
  const codeIconThemeId = settings ? (settings.iconThemeBySpace.code ?? settings.iconThemeBySpace.default) : undefined;
  const coworkIconThemeId = settings ? (settings.iconThemeBySpace.cowork ?? settings.iconThemeBySpace.default) : undefined;
  const busy = createIconTheme.isPending || updateIconTheme.isPending || deleteIconTheme.isPending || updateSettings.isPending;
  const scopeDisabled = !scope.code && !scope.cowork;

  const save = async (selectAfterSave: boolean) => {
    setErrorMessage(null);
    setMessage(null);
    if (selectAfterSave && scopeDisabled) {
      setErrorMessage('Selecione Code, Cowork ou ambos antes de aplicar.');
      return;
    }

    const artifact = iconDraftToArtifact(draft);
    const validationError = validateIconArtifact(artifact);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    try {
      if (draft.id) {
        const theme = await updateIconTheme.mutateAsync({ id: draft.id, ...artifact });
        if (selectAfterSave) await applyIconTheme(theme.id);
      } else {
        const theme = await createIconTheme.mutateAsync(artifact);
        if (selectAfterSave) await applyIconTheme(theme.id);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Falha ao salvar tema de ícones.');
    }
  };

  const applyIconTheme = async (id: string) => {
    await updateSettings.mutateAsync({
      iconThemeBySpace: {
        default: id,
        code: scope.code ? id : null,
        cowork: scope.cowork ? id : null,
      },
    });
  };

  const selectIconTheme = async (id: string) => {
    setErrorMessage(null);
    setMessage(null);
    if (scopeDisabled) {
      setErrorMessage('Selecione Code, Cowork ou ambos antes de aplicar.');
      return;
    }
    try {
      await applyIconTheme(id);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Falha ao selecionar tema de ícones.');
    }
  };

  const remove = async () => {
    if (!draft.id) return;
    setErrorMessage(null);
    setMessage(null);
    try {
      await deleteIconTheme.mutateAsync({ id: draft.id });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Falha ao deletar tema de ícones.');
    }
  };

  const setImage = async (file: File | undefined, onDataUri: (dataUri: string) => void) => {
    setErrorMessage(null);
    if (!file) return;
    try {
      onDataUri(await readImageFile(file));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Falha ao carregar imagem.');
    }
  };

  return (
    <div style={responsiveManagerGridStyle}>
      <div style={{ ...panelStyle, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <PanelHeader icon="File" title="Ícones disponíveis" meta={`${availableIconThemes.length} itens`} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 10, borderBottom: '1px solid var(--lk-border)' }}>
          <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600 }}>Aplicar em</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <ScopeToggle label="Code" checked={scope.code} onChange={(checked) => setScope({ ...scope, code: checked })} />
            <ScopeToggle label="Cowork" checked={scope.cowork} onChange={(checked) => setScope({ ...scope, cowork: checked })} />
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10 }}>
          {availableIconThemes.map((theme) => (
            <IconThemeListItem
              key={theme.id}
              theme={theme}
              activeCode={theme.id === codeIconThemeId}
              activeCowork={theme.id === coworkIconThemeId}
              activeDefault={theme.id === defaultIconThemeId}
              editable={localIconThemeIds.has(theme.id)}
              onEdit={() => {
                const localTheme = localIconThemes.find((item) => item.id === theme.id);
                if (localTheme) setDraft(iconDraftFromLocal(localTheme));
              }}
              onSelect={() => selectIconTheme(theme.id)}
              disabled={busy || scopeDisabled}
            />
          ))}
          {availableIconThemesQuery.isLoading ? <SmallMutedText>Carregando ícones...</SmallMutedText> : null}
        </div>
      </div>

      <div style={{ ...panelStyle, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <PanelHeader icon="File" title={draft.id ? 'Editar tema de ícones local' : 'Criar tema de ícones local'} meta={draft.id ? 'editável' : 'novo'} />
        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={pickerRowStyle}>
            <LocalIconThemePicker
              value={draft.id ?? ''}
              themes={localIconThemes}
              onChange={(id) => {
                const selected = localIconThemes.find((theme) => theme.id === id);
                setDraft(selected ? iconDraftFromLocal(selected) : createIconDraft());
                setMessage(null);
                setErrorMessage(null);
              }}
            />
            <Button size="sm" onClick={() => setDraft(createIconDraft())} leftIcon={<Icon name="Plus" size="sm" />}>
              Novo
            </Button>
          </div>

          <div style={compactFieldGridStyle}>
            <Field label="Nome">
              <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} style={inputStyle} />
            </Field>
            <Field label="Semver">
              <input value={draft.semver} onChange={(event) => setDraft({ ...draft, semver: event.target.value })} style={inputStyle} />
            </Field>
          </div>

          <Field label="Descrição">
            <textarea
              rows={3}
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              style={{ ...inputStyle, height: 'auto', resize: 'vertical', padding: '10px 12px' }}
            />
          </Field>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 10, minWidth: 0 }}>
            <ImageUploadField
              label="Arquivo padrão"
              value={draft.fileImage}
              onChange={(file) => setImage(file, (dataUri) => setDraft((current) => ({ ...current, fileImage: dataUri })))}
            />
            <ImageUploadField
              label="Pasta"
              value={draft.folderImage}
              onChange={(file) => setImage(file, (dataUri) => setDraft((current) => ({ ...current, folderImage: dataUri })))}
            />
            <ImageUploadField
              label="Pasta aberta"
              value={draft.folderOpenImage}
              onChange={(file) => setImage(file, (dataUri) => setDraft((current) => ({ ...current, folderOpenImage: dataUri })))}
            />
          </div>

          <RuleEditor
            title="Extensões de arquivo"
            emptyLabel="Nenhuma extensão customizada."
            inputPlaceholder=".ts, json, mdx"
            valueLabel="Extensão"
            rules={draft.extensionRules}
            onAdd={() => setDraft({ ...draft, extensionRules: [...draft.extensionRules, createIconRuleDraft('ts')] })}
            onChange={(extensionRules) => setDraft({ ...draft, extensionRules })}
            onImage={(ruleId, file) =>
              setImage(file, (dataUri) =>
                setDraft((current) => ({
                  ...current,
                  extensionRules: current.extensionRules.map((rule) => (rule.id === ruleId ? { ...rule, dataUri } : rule)),
                })),
              )
            }
          />

          <RuleEditor
            title="Pastas por nome"
            emptyLabel="Nenhuma pasta customizada."
            inputPlaceholder="src, public, tests"
            valueLabel="Nome da pasta"
            rules={draft.folderRules}
            onAdd={() => setDraft({ ...draft, folderRules: [...draft.folderRules, createIconRuleDraft('src')] })}
            onChange={(folderRules) => setDraft({ ...draft, folderRules })}
            onImage={(ruleId, file) =>
              setImage(file, (dataUri) =>
                setDraft((current) => ({
                  ...current,
                  folderRules: current.folderRules.map((rule) => (rule.id === ruleId ? { ...rule, dataUri } : rule)),
                })),
              )
            }
          />

          <InlineStatus error={errorMessage} message={message} />

          <div style={actionRowStyle}>
            {draft.id ? (
              <Button variant="ghost" size="sm" disabled={busy} onClick={remove} leftIcon={<Icon name="Trash" size="sm" />}>
                Deletar
              </Button>
            ) : null}
            <Button size="sm" disabled={busy} onClick={() => void save(false)}>
              Salvar
            </Button>
            <Button variant="primary" size="sm" disabled={busy || scopeDisabled} onClick={() => void save(true)} leftIcon={<Icon name="Check" size="sm" />}>
              Salvar e selecionar
            </Button>
          </div>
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

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={fieldStackStyle}>
      <span style={labelStyle}>{label}</span>
      {children}
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      <input type="color" value={value} onChange={(event) => onChange(event.target.value)} style={{ ...inputStyle, height: 34, padding: 4 }} />
    </Field>
  );
}

function ThemeSwatch({ label, value, foreground }: { label: string; value: string; foreground?: string }) {
  return (
    <div
      style={{
        flex: 1,
        minWidth: 104,
        height: 54,
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
        background: value,
        color: foreground ?? 'var(--lk-fg)',
        display: 'flex',
        alignItems: 'flex-end',
        padding: 8,
        fontSize: 11,
        fontWeight: 600,
      }}
    >
      {label}
    </div>
  );
}

function ThemeListItem({
  theme,
  active,
  editable,
  onEdit,
  onSelect,
  disabled,
}: {
  theme: ColorThemeManifest;
  active: boolean;
  editable: boolean;
  onEdit: () => void;
  onSelect: () => void;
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
        <Button size="sm" variant={active ? 'default' : 'primary'} disabled={disabled || active} onClick={onSelect}>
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
  disabled,
}: {
  theme: IconThemeManifest;
  activeCode: boolean;
  activeCowork: boolean;
  activeDefault: boolean;
  editable: boolean;
  onEdit: () => void;
  onSelect: () => void;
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
        <Button size="sm" variant={active ? 'default' : 'primary'} disabled={disabled} onClick={onSelect}>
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

function ImageUploadField({ label, value, onChange }: { label: string; value: string; onChange: (file: File | undefined) => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7, minWidth: 0 }}>
      <span style={labelStyle}>{label}</span>
      <div
        style={{
          height: 78,
          border: '1px solid var(--lk-border)',
          borderRadius: 8,
          background: 'var(--lk-bg-2)',
          display: 'grid',
          placeItems: 'center',
          overflow: 'hidden',
        }}
      >
        <img src={value} alt="" style={{ width: 44, height: 44, objectFit: 'contain', display: 'block' }} />
      </div>
      <input
        type="file"
        accept="image/svg+xml,image/png,image/jpeg,image/webp,image/gif"
        onChange={(event) => onChange(event.target.files?.[0])}
        style={{ ...inputStyle, minWidth: 0, width: '100%' }}
      />
    </div>
  );
}

function RuleEditor({
  title,
  emptyLabel,
  inputPlaceholder,
  valueLabel,
  rules,
  onAdd,
  onChange,
  onImage,
}: {
  title: string;
  emptyLabel: string;
  inputPlaceholder: string;
  valueLabel: string;
  rules: IconRuleDraft[];
  onAdd: () => void;
  onChange: (rules: IconRuleDraft[]) => void;
  onImage: (ruleId: string, file: File | undefined) => void;
}) {
  return (
    <div style={{ border: '1px solid var(--lk-border)', borderRadius: 8, background: 'var(--lk-bg-2)', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 10px', borderBottom: '1px solid var(--lk-border)' }}>
        <div style={{ fontSize: 12, fontWeight: 650, flex: 1 }}>{title}</div>
        <Button size="sm" onClick={onAdd} leftIcon={<Icon name="Plus" size="sm" />}>
          Adicionar
        </Button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10 }}>
        {rules.map((rule) => (
          <div
            key={rule.id}
            style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 8, alignItems: 'end', minWidth: 0 }}
          >
            <Field label={valueLabel}>
              <input
                value={rule.value}
                placeholder={inputPlaceholder}
                onChange={(event) => onChange(rules.map((item) => (item.id === rule.id ? { ...item, value: event.target.value } : item)))}
                style={inputStyle}
              />
            </Field>
            <div
              style={{
                height: 34,
                minWidth: 0,
                border: '1px solid var(--lk-border)',
                borderRadius: 8,
                background: 'var(--lk-panel)',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <img src={rule.dataUri} alt="" style={{ width: 22, height: 22, objectFit: 'contain', display: 'block' }} />
            </div>
            <Field label="Imagem">
              <input
                type="file"
                accept="image/svg+xml,image/png,image/jpeg,image/webp,image/gif"
                onChange={(event) => onImage(rule.id, event.target.files?.[0])}
                style={{ ...inputStyle, minWidth: 0, width: '100%' }}
              />
            </Field>
            <Button
              iconOnly
              size="sm"
              variant="ghost"
              aria-label={`Remover regra ${rule.value || title}`}
              onClick={() => onChange(rules.filter((item) => item.id !== rule.id))}
              style={{ justifySelf: 'end' }}
            >
              <Icon name="Trash" size="sm" />
            </Button>
          </div>
        ))}
        {rules.length === 0 ? <SmallMutedText>{emptyLabel}</SmallMutedText> : null}
      </div>
    </div>
  );
}

function ScopeToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--lk-fg-2)' }}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

function LocalThemePicker({ value, themes, onChange }: { value: string; themes: LocalTheme[]; onChange: (id: string) => void }) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} style={{ ...inputStyle, maxWidth: 320, flex: '1 1 220px', minWidth: 0 }}>
      <option value="">Novo tema</option>
      {themes.map((theme) => (
        <option key={theme.id} value={theme.id}>
          {theme.name}
        </option>
      ))}
    </select>
  );
}

function LocalIconThemePicker({ value, themes, onChange }: { value: string; themes: LocalIconTheme[]; onChange: (id: string) => void }) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} style={{ ...inputStyle, maxWidth: 320, flex: '1 1 220px', minWidth: 0 }}>
      <option value="">Novo tema de ícones</option>
      {themes.map((theme) => (
        <option key={theme.id} value={theme.id}>
          {theme.name}
        </option>
      ))}
    </select>
  );
}

function InlineStatus({ error, message }: { error: string | null; message: string | null }) {
  if (!error && !message) return null;
  return <div style={{ fontSize: 12, color: error ? 'var(--lk-err)' : 'var(--lk-ok)' }}>{error ?? message}</div>;
}

function SmallMutedText({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{children}</div>;
}

function createThemeDraft(): ThemeDraft {
  return {
    id: null,
    name: 'Tema custom',
    description: 'Tema local criado no Console.',
    semver: '1.0.0',
    modeHint: 'dark',
    background: '#282a36',
    panel: '#303241',
    foreground: '#f8f8f2',
    accent: '#bd93f9',
    border: '#44475a',
  };
}

function themeDraftFromLocal(theme: LocalTheme): ThemeDraft {
  return {
    id: theme.id,
    name: theme.name,
    description: theme.description,
    semver: theme.semver,
    modeHint: theme.modeHint,
    background: safeHex(theme.tokens['--lk-bg'], '#282a36'),
    panel: safeHex(theme.tokens['--lk-panel'], '#303241'),
    foreground: safeHex(theme.tokens['--lk-fg'], '#f8f8f2'),
    accent: safeHex(theme.tokens['--lk-accent'], '#bd93f9'),
    border: safeHex(theme.tokens['--lk-border'], '#44475a'),
  };
}

function themeDraftToArtifact(draft: ThemeDraft): AppearanceThemeArtifact {
  return {
    manifestVersion: '1.0',
    type: 'theme',
    name: draft.name.trim(),
    description: draft.description.trim(),
    semver: draft.semver.trim(),
    modeHint: draft.modeHint,
    tokens: buildThemeTokens({
      background: draft.background,
      panel: draft.panel,
      foreground: draft.foreground,
      accent: draft.accent,
      border: draft.border,
    }),
    preview: {
      background: draft.background,
      foreground: draft.foreground,
      accent: draft.accent,
    },
  };
}

function validateThemeArtifact(artifact: AppearanceThemeArtifact): string | null {
  if (!artifact.name) return 'Nome do tema é obrigatório.';
  if (!artifact.description) return 'Descrição do tema é obrigatória.';
  if (!SEMVER_REGEX.test(artifact.semver)) return 'Semver inválido (ex.: 1.0.0).';
  return null;
}

function createIconDraft(): IconDraft {
  return {
    id: null,
    name: 'Ícones custom',
    description: 'Tema de ícones local criado no Console.',
    semver: '1.0.0',
    fileImage: toSvgDataUri(DEFAULT_FILE_SVG),
    folderImage: toSvgDataUri(DEFAULT_FOLDER_SVG),
    folderOpenImage: toSvgDataUri(DEFAULT_FOLDER_OPEN_SVG),
    extensionRules: [createIconRuleDraft('ts', toSvgDataUri(DEFAULT_TYPESCRIPT_SVG)), createIconRuleDraft('json', toSvgDataUri(DEFAULT_JSON_SVG))],
    folderRules: [createIconRuleDraft('src', toSvgDataUri(DEFAULT_SRC_FOLDER_SVG))],
  };
}

function createIconRuleDraft(value: string, dataUri = toSvgDataUri(DEFAULT_FILE_SVG)): IconRuleDraft {
  return {
    id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
    value,
    dataUri,
  };
}

function iconDraftFromLocal(theme: LocalIconTheme): IconDraft {
  const definition = theme.definition;
  const definitions = definition?.iconDefinitions ?? {};
  const iconPath = (id: string | undefined, fallback: string) => {
    const value = id ? definitions[id]?.iconPath : null;
    return value?.startsWith('data:image/') ? value : fallback;
  };
  const fileImage = iconPath(definition?.file, toSvgDataUri(DEFAULT_FILE_SVG));
  const folderImage = iconPath(definition?.folder, toSvgDataUri(DEFAULT_FOLDER_SVG));
  const folderOpenImage = iconPath(definition?.folderExpanded, toSvgDataUri(DEFAULT_FOLDER_OPEN_SVG));

  const extensionRules = Object.entries(definition?.fileExtensions ?? {})
    .map(([extension, definitionId]) => {
      const dataUri = definitions[definitionId]?.iconPath;
      return dataUri?.startsWith('data:image/') ? createIconRuleDraft(extension, dataUri) : null;
    })
    .filter((rule): rule is IconRuleDraft => Boolean(rule));
  const folderRules = Object.entries(definition?.folderNames ?? {})
    .map(([folderName, definitionId]) => {
      const dataUri = definitions[definitionId]?.iconPath;
      return dataUri?.startsWith('data:image/') ? createIconRuleDraft(folderName, dataUri) : null;
    })
    .filter((rule): rule is IconRuleDraft => Boolean(rule));

  return {
    id: theme.id,
    name: theme.name,
    description: theme.description,
    semver: theme.semver,
    fileImage,
    folderImage,
    folderOpenImage,
    extensionRules,
    folderRules,
  };
}

function iconDraftToArtifact(draft: IconDraft): AppearanceIconThemeArtifact {
  return {
    manifestVersion: '1.0',
    type: 'iconTheme',
    name: draft.name.trim(),
    description: draft.description.trim(),
    semver: draft.semver.trim(),
    fileIcons: {},
    folderIcons: {},
    definition: buildIconThemeDefinition(draft),
    fallback: {
      file: 'File',
      folder: 'Folder',
      folderOpen: 'Folder',
    },
  };
}

function validateIconArtifact(artifact: AppearanceIconThemeArtifact): string | null {
  if (!artifact.name) return 'Nome do tema de ícones é obrigatório.';
  if (!artifact.description) return 'Descrição do tema de ícones é obrigatória.';
  if (!SEMVER_REGEX.test(artifact.semver)) return 'Semver inválido (ex.: 1.0.0).';
  if (!artifact.definition?.file || !artifact.definition.folder) return 'Ícones padrão de arquivo e pasta são obrigatórios.';
  return null;
}

function buildIconThemeDefinition(draft: IconDraft): VsCodeIconThemeDefinition {
  const iconDefinitions: VsCodeIconThemeDefinition['iconDefinitions'] = {
    file: { iconPath: draft.fileImage },
    folder: { iconPath: draft.folderImage },
    folderOpen: { iconPath: draft.folderOpenImage },
  };
  const fileExtensions: Record<string, string> = {};
  const folderNames: Record<string, string> = {};
  const folderNamesExpanded: Record<string, string> = {};

  for (const rule of draft.extensionRules) {
    const extension = normalizeExtension(rule.value);
    if (!extension) continue;
    const id = safeDefinitionId(`ext-${extension}`);
    iconDefinitions[id] = { iconPath: rule.dataUri };
    fileExtensions[extension] = id;
  }

  for (const rule of draft.folderRules) {
    const folderName = normalizeFolderName(rule.value);
    if (!folderName) continue;
    const id = safeDefinitionId(`folder-${folderName}`);
    iconDefinitions[id] = { iconPath: rule.dataUri };
    folderNames[folderName] = id;
    folderNamesExpanded[folderName] = id;
  }

  return {
    iconDefinitions,
    file: 'file',
    folder: 'folder',
    folderExpanded: 'folderOpen',
    fileExtensions,
    fileNames: {},
    folderNames,
    folderNamesExpanded,
    languageIds: {},
    fonts: [],
  };
}

async function readImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Envie uma imagem SVG, PNG, JPEG, WebP ou GIF.');
  if (!['image/svg+xml', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new Error('Formato não suportado. Use SVG, PNG, JPEG, WebP ou GIF.');
  }
  if (file.size > IMAGE_MAX_BYTES) throw new Error('Imagem muito grande. Use até 256 KB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
    reader.onload = () => {
      const value = reader.result;
      if (typeof value !== 'string' || !value.startsWith('data:image/')) reject(new Error('Imagem inválida.'));
      else resolve(value);
    };
    reader.readAsDataURL(file);
  });
}

function sortColorThemes(themes: ColorThemeManifest[]): ColorThemeManifest[] {
  return [...themes].sort((left, right) => sourceRank(left.sourceExtensionId) - sourceRank(right.sourceExtensionId) || left.label.localeCompare(right.label));
}

function sortIconThemes(themes: IconThemeManifest[]): IconThemeManifest[] {
  return [...themes].sort((left, right) => sourceRank(left.sourceExtensionId) - sourceRank(right.sourceExtensionId) || left.label.localeCompare(right.label));
}

function sourceRank(sourceExtensionId: string): number {
  if (sourceExtensionId.startsWith('lilka-local:')) return 0;
  if (sourceExtensionId === 'lilka.builtin') return 1;
  if (sourceExtensionId.startsWith('lilka-marketplace:')) return 2;
  return 3;
}

function sourceLabel(sourceExtensionId: string): string {
  if (sourceExtensionId.startsWith('lilka-local:')) return 'local';
  if (sourceExtensionId === 'lilka.builtin') return 'builtin';
  if (sourceExtensionId.startsWith('lilka-marketplace:')) return 'marketplace';
  if (sourceExtensionId.startsWith('open-vsx.')) return 'open-vsx';
  return sourceExtensionId;
}

function normalizeExtension(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^\./, '')
    .replace(/[^a-z0-9._-]/g, '');
}

function normalizeFolderName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\\/]/g, '')
    .replace(/[^a-z0-9._-]/g, '');
}

function safeDefinitionId(value: string): string {
  return value.replace(/[^a-z0-9_-]/gi, '-').replace(/-+/g, '-');
}

function safeHex(value: string | undefined, fallback: string): string {
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function toSvgDataUri(svg: string): string {
  const trimmed = svg.trim();
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(trimmed)))}`;
}

function buildThemeTokens({
  background,
  panel,
  foreground,
  accent,
  border,
}: {
  background: string;
  panel: string;
  foreground: string;
  accent: string;
  border: string;
}) {
  return {
    '--lk-bg': background,
    '--lk-bg-2': mixHex(background, panel, 0.45),
    '--lk-bg-3': panel,
    '--lk-panel': panel,
    '--lk-border': border,
    '--lk-border-strong': mixHex(border, foreground, 0.18),
    '--lk-divider': mixHex(background, border, 0.72),
    '--lk-fg': foreground,
    '--lk-fg-2': mixHex(background, foreground, 0.78),
    '--lk-fg-3': mixHex(background, foreground, 0.58),
    '--lk-fg-4': mixHex(background, foreground, 0.42),
    '--lk-accent': accent,
    '--lk-accent-2': mixHex(accent, foreground, 0.14),
    '--lk-accent-soft': mixHex(background, accent, 0.22),
    '--lk-accent-ring': mixHex(background, accent, 0.34),
    '--lk-ok': '#50fa7b',
    '--lk-ok-soft': mixHex(background, '#50fa7b', 0.18),
    '--lk-run': '#f1fa8c',
    '--lk-run-soft': mixHex(background, '#f1fa8c', 0.18),
    '--lk-err': '#ff5555',
    '--lk-err-soft': mixHex(background, '#ff5555', 0.18),
    '--lk-info': '#8be9fd',
    '--lk-info-soft': mixHex(background, '#8be9fd', 0.18),
  };
}

function mixHex(a: string, b: string, amount: number): string {
  const left = hexToRgb(a);
  const right = hexToRgb(b);
  if (!left || !right) return a;
  const mix = (x: number, y: number) => Math.round(x + (y - x) * amount);
  return rgbToHex(mix(left.r, right.r), mix(left.g, right.g), mix(left.b, right.b));
}

function hexToRgb(value: string): { r: number; g: number; b: number } | null {
  const normalized = value.replace('#', '').trim();
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return null;
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

const DEFAULT_FOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#bd93f9" d="M6 17a6 6 0 0 1 6-6h14l6 6h20a6 6 0 0 1 6 6v4H6z"/><path fill="#8be9fd" d="M6 25h52v24a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6z"/></svg>`;

const DEFAULT_FOLDER_OPEN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#bd93f9" d="M6 18a6 6 0 0 1 6-6h14l6 6h18a6 6 0 0 1 6 6v3H20l-5 23H6z"/><path fill="#8be9fd" d="M18 27h42l-7 27H11z"/></svg>`;

const DEFAULT_SRC_FOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#50fa7b" d="M6 17a6 6 0 0 1 6-6h14l6 6h20a6 6 0 0 1 6 6v4H6z"/><path fill="#8be9fd" d="M6 25h52v24a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6z"/><path fill="#282a36" d="m25 42-7-7 7-7 4 4-3 3 3 3zm14 0-4-4 3-3-3-3 4-4 7 7z"/></svg>`;

const DEFAULT_FILE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#f8f8f2" d="M16 6h23l9 9v43H16z"/><path fill="#d6d6d0" d="M39 6v11h9"/></svg>`;

const DEFAULT_TYPESCRIPT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#3178c6" d="M8 8h48v48H8z"/><path fill="#fff" d="M18 25h25v6h-9v21h-7V31h-9z"/></svg>`;

const DEFAULT_JSON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#f1fa8c" d="M16 6h24l8 8v44H16z"/><path fill="#282a36" d="M25 42c-4 0-7-3-7-8s3-8 7-8v5c-1 0-2 1-2 3s1 3 2 3zm14 0v-5c1 0 2-1 2-3s-1-3-2-3v-5c4 0 7 3 7 8s-3 8-7 8z"/></svg>`;
