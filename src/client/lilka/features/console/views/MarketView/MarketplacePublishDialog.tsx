import JSZip from 'jszip';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { resolveApiRestOrigin } from '@/client/lilka/config';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { apiTrpc, trpc } from '@/client/lilka/service';
import { buildSkillPublicationContent } from './marketplace-publication-artifacts';

export interface MarketplacePublishDialogProps {
  initialTheme?: { id: string; name: string; description: string; semver: string };
  onClose: () => void;
  onPublished?: (listingId: string) => void;
}

type ListingType = 'agency' | 'agent' | 'skill' | 'theme' | 'iconTheme' | 'tool' | 'toolPack';
type VisualPublishMode = 'new' | 'existing';
type AppearanceThemeEntityLike = {
  name: string;
  description?: string | null;
  tokens: Record<string, string>;
  preview?: Record<string, unknown> | null;
  background?: Record<string, unknown> | null;
  ui?: Record<string, unknown> | null;
  editor?: Record<string, unknown> | null;
};
type AppearanceIconEntityLike = {
  name: string;
  description?: string | null;
  definition: Record<string, unknown>;
  assets?: Record<string, string>;
  fallback?: Record<string, unknown> | null;
};

const SEMVER_REGEX = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const MARKETPLACE_OVERLAY_Z_INDEX = 1200;

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  padding: 'max(8px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left))',
  overflow: 'auto',
  zIndex: MARKETPLACE_OVERLAY_Z_INDEX,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const modalStyle: CSSProperties = {
  width: 'min(720px, 100%)',
  maxWidth: 'calc(100vw - 16px)',
  maxHeight: 'calc(100dvh - 16px)',
  minHeight: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  overflow: 'hidden',
  outline: 'none',
};

const labelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
  overflowWrap: 'anywhere',
};

const fieldStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  minWidth: 0,
};

const fieldsetStyle: CSSProperties = {
  border: 0,
  margin: 0,
  padding: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const fieldHelpStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
};

const fieldErrorStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-err)',
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
};

const typeTabsStyle: CSSProperties = {
  display: 'flex',
  gap: 2,
  flexWrap: 'wrap',
  background: 'var(--lk-bg-2)',
  padding: 2,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  alignSelf: 'flex-start',
  minWidth: 0,
};

const modalBodyStyle: CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  overflowY: 'auto',
};

const modalHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
  flexWrap: 'wrap',
};

const modalTitleStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  fontWeight: 600,
  fontSize: 13,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const modalFooterStyle: CSSProperties = {
  padding: 12,
  borderTop: '1px solid var(--lk-border)',
  display: 'flex',
  gap: 8,
  justifyContent: 'flex-end',
  flexWrap: 'wrap',
};

const controlStyle: CSSProperties = {
  ...inputStyle,
  minHeight: 44,
};

export function MarketplacePublishDialog({ onClose, onPublished, initialTheme }: MarketplacePublishDialogProps) {
  const dialogRef = useRef<HTMLFormElement>(null);
  const apiUtils = apiTrpc.useUtils();
  const localClient = trpc.useUtils().client;
  const { getAccessToken } = useAuth();
  const [type, setType] = useState<ListingType>(initialTheme ? 'theme' : 'tool');
  const [entityId, setEntityId] = useState(initialTheme?.id ?? '');
  const [projectId, setProjectId] = useState('');
  const [priceMinor, setPriceMinor] = useState(0);
  const [licenseCode, setLicenseCode] = useState('MIT');
  const [redistributionAttested, setRedistributionAttested] = useState(false);
  const [semver, setSemver] = useState(initialTheme?.semver ?? '1.0.0');
  const [title, setTitle] = useState(initialTheme?.name ?? '');
  const [description, setDescription] = useState(initialTheme?.description ?? '');
  const [tagsRaw, setTagsRaw] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [isPackaging, setIsPackaging] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [visualMode, setVisualMode] = useState<VisualPublishMode>(initialTheme ? 'existing' : 'new');
  const [themeModeHint, setThemeModeHint] = useState<'dark' | 'light'>('dark');
  const [themeBackground, setThemeBackground] = useState('#282a36');
  const [themePanel, setThemePanel] = useState('#303241');
  const [themeForeground, setThemeForeground] = useState('#f8f8f2');
  const [themeAccent, setThemeAccent] = useState('#bd93f9');
  const [themeBorder, setThemeBorder] = useState('#44475a');
  const [folderSvg, setFolderSvg] = useState(DEFAULT_FOLDER_SVG);
  const [fileSvg, setFileSvg] = useState(DEFAULT_FILE_SVG);
  const [typescriptSvg, setTypescriptSvg] = useState(DEFAULT_TYPESCRIPT_SVG);
  const [jsonSvg, setJsonSvg] = useState(DEFAULT_JSON_SVG);
  const themesQuery = trpc.appearanceThemeRouter.queryAppearanceThemes.useQuery();
  const iconThemesQuery = trpc.appearanceIconRouter.queryAppearanceIcons.useQuery();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();
  const toolCatalog = trpc.customToolRouter.list.useQuery({ projectId }, { enabled: Boolean(projectId) && (type === 'tool' || type === 'toolPack') });

  const busy = isPackaging || isPublishing;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusFirstDialogControl(dialogRef.current);

    const onKey = (event: KeyboardEvent) => handleDialogKeydown(event, dialogRef.current, busyRef.current, onClose);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previouslyFocused?.focus();
    };
  }, [onClose]);

  const tags = useMemo(
    () =>
      tagsRaw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10),
    [tagsRaw],
  );

  const handleSubmit = async () => {
    if (busy) return;
    setSubmitAttempted(true);
    setErrorMessage(null);
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const trimmedEntityId = entityId.trim();
    const trimmedSemver = semver.trim();
    const isVisualCreation = (type === 'theme' || type === 'iconTheme') && visualMode === 'new';
    if (!trimmedTitle) return setErrorMessage('Informe o título público do listing.');
    if (!trimmedDescription) return setErrorMessage('Descreva o que este listing entrega para quem instalar.');
    if (!isVisualCreation && !trimmedEntityId) return setErrorMessage(`Selecione o ${artifactLabel(type).toLowerCase()} que será empacotado.`);
    if (!SEMVER_REGEX.test(trimmedSemver)) return setErrorMessage('Use uma versão no formato 1.0.0 ou 1.2.0-beta.');

    setIsPackaging(true);
    try {
      if (type === 'tool' || type === 'toolPack') {
        if (!projectId) throw new Error('Selecione o projeto proprietário do artefato.');
        const selected =
          type === 'tool'
            ? toolCatalog.data?.tools.find((item) => item.ref === trimmedEntityId)
            : toolCatalog.data?.packs.find((item) => item.ref === trimmedEntityId);
        if (!selected) throw new Error('Artefato selecionado não encontrado no projeto.');
        const selectedArtifact = type === 'tool' ? toolEntityToArtifact(selected as Record<string, unknown>) : (selected as { artifact?: unknown }).artifact;
        if (!selectedArtifact || typeof selectedArtifact !== 'object') throw new Error('O artefato selecionado não possui manifesto publicável.');
        if (!redistributionAttested) throw new Error('Confirme que você possui o direito de redistribuir este artefato.');
        const artifact = { ...(selectedArtifact as Record<string, unknown>), version: trimmedSemver };
        const submission = await publishToolArtifact({
          artifact,
          type,
          priceMinor,
          licenseCode: licenseCode.trim(),
          redistributionAttested,
          support: { title: trimmedTitle, description: trimmedDescription, tags },
          getAccessToken,
        });
        onPublished?.(submission.id);
        onClose();
        return;
      }
      let listingId: string;
      if (type === 'skill') {
        const skill = await localClient.skillRouter.querySkillById.query({ id: trimmedEntityId });
        if (!skill) throw new Error('Skill selecionada não encontrada.');
        const content = buildSkillPublicationContent(skill.files ?? [], trimmedSemver);
        setIsPublishing(true);
        const entry = await apiUtils.client.skillCatalogRouter.publishSkill.mutate({
          name: trimmedTitle,
          description: trimmedDescription,
          version: trimmedSemver,
          ...content,
          tags,
          price: 0,
          currency: 'USD',
        });
        listingId = entry.id;
      } else if (type === 'theme') {
        const artifact =
          visualMode === 'new'
            ? await createThemeArtifact()
            : themeEntityToArtifact(requireSelectedTheme(trimmedEntityId) as AppearanceThemeEntityLike, trimmedSemver);
        setIsPublishing(true);
        const entry = await apiUtils.client.appearanceRouter.publishTheme.mutate({
          ...artifact,
          name: trimmedTitle,
          description: trimmedDescription,
          version: trimmedSemver,
        });
        listingId = entry.id;
      } else if (type === 'iconTheme') {
        const artifact =
          visualMode === 'new'
            ? await createIconThemeArtifact()
            : iconEntityToArtifact(requireSelectedIconTheme(trimmedEntityId) as AppearanceIconEntityLike, trimmedSemver);
        setIsPublishing(true);
        const entry = await apiUtils.client.appearanceRouter.publishIcon.mutate({
          ...artifact,
          assets: artifact.assets ?? {},
          name: trimmedTitle,
          description: trimmedDescription,
          version: trimmedSemver,
        });
        listingId = entry.id;
      } else {
        throw new Error('Publicação deste tipo ainda não está disponível.');
      }
      void apiUtils.invalidate();
      onPublished?.(listingId);
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Falha ao gerar snapshot do pacote.');
    } finally {
      setIsPackaging(false);
      setIsPublishing(false);
    }
  };

  const createThemeArtifact = async () => {
    const artifact = {
      manifestVersion: '1.0' as const,
      type: 'theme' as const,
      name: title.trim(),
      description: description.trim(),
      semver: semver.trim(),
      modeHint: themeModeHint,
      tokens: buildThemeTokens({
        background: themeBackground,
        panel: themePanel,
        foreground: themeForeground,
        accent: themeAccent,
        border: themeBorder,
      }),
      preview: {
        background: themeBackground,
        foreground: themeForeground,
        accent: themeAccent,
      },
    };
    return artifact;
  };

  const createIconThemeArtifact = async () => {
    const artifact = {
      manifestVersion: '1.0' as const,
      type: 'iconTheme' as const,
      name: title.trim(),
      description: description.trim(),
      semver: semver.trim(),
      fileIcons: {},
      folderIcons: {},
      assets: {},
      definition: buildIconThemeDefinition({
        folderSvg,
        fileSvg,
        typescriptSvg,
        jsonSvg,
      }),
      fallback: {
        file: 'File' as const,
        folder: 'Folder' as const,
        folderOpen: 'Folder' as const,
      },
    };
    return artifact;
  };

  const requireSelectedTheme = (id: string) => {
    const theme = ((themesQuery.data ?? []) as Array<Record<string, unknown>>).find((item) => item.id === id);
    if (!theme) throw new Error('Tema selecionado não encontrado.');
    return theme;
  };

  const requireSelectedIconTheme = (id: string) => {
    const iconTheme = ((iconThemesQuery.data ?? []) as Array<Record<string, unknown>>).find((item) => item.id === id);
    if (!iconTheme) throw new Error('Tema de ícones selecionado não encontrado.');
    return iconTheme;
  };

  const typeOptions: Array<{ id: ListingType; label: string }> = [
    { id: 'tool', label: 'Tool' },
    { id: 'toolPack', label: 'Tool pack' },
    { id: 'skill', label: 'Skill' },
    { id: 'theme', label: 'Tema' },
    { id: 'iconTheme', label: 'Ícones' },
  ];

  const busyLabel = isPublishing ? 'Publicando…' : 'Empacotando…';
  const isVisualCreation = (type === 'theme' || type === 'iconTheme') && visualMode === 'new';
  const trimmedTitle = title.trim();
  const trimmedDescription = description.trim();
  const trimmedEntityId = entityId.trim();
  const trimmedSemver = semver.trim();
  const showTitleError = submitAttempted && !trimmedTitle;
  const showDescriptionError = submitAttempted && !trimmedDescription;
  const showEntityError = submitAttempted && !isVisualCreation && !trimmedEntityId;
  const showSemverError = submitAttempted && !SEMVER_REGEX.test(trimmedSemver);
  const statusId = errorMessage || busy ? 'marketplace-publish-status' : undefined;
  const describedBy = ['marketplace-publish-description', statusId].filter(Boolean).join(' ');

  const overlay = (
    <div style={backdropStyle}>
      <button
        type="button"
        aria-label="Fechar diálogo de publicação no marketplace"
        onClick={onClose}
        disabled={busy}
        tabIndex={-1}
        style={backdropButtonStyle}
      />
      <form
        ref={dialogRef}
        style={modalStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="marketplace-publish-title"
        aria-describedby={describedBy}
        tabIndex={-1}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        <div style={modalHeaderStyle}>
          <Icon name="Plus" size="sm" aria-hidden="true" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id="marketplace-publish-title" style={modalTitleStyle}>
              Publicar no marketplace
            </div>
            <div id="marketplace-publish-description" style={{ marginTop: 3, ...fieldHelpStyle }}>
              Escolha o artefato, revise os dados públicos e envie um snapshot para o catálogo.
            </div>
          </div>
          <Button variant="ghost" size="sm" iconOnly aria-label="Fechar diálogo de publicação no marketplace" onClick={onClose} disabled={busy} type="button">
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>

        <div style={modalBodyStyle}>
          <fieldset style={fieldsetStyle} disabled={busy}>
            <legend id="marketplace-publish-type-label" style={labelStyle}>
              Tipo de listing
            </legend>
            <div style={typeTabsStyle}>
              {typeOptions.map((opt) => {
                const active = opt.id === type;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setType(opt.id);
                      setEntityId('');
                      setErrorMessage(null);
                    }}
                    aria-pressed={active}
                    aria-label={`Publicar ${opt.label.toLowerCase()}`}
                    disabled={busy}
                    style={{
                      alignItems: 'center',
                      display: 'flex',
                      justifyContent: 'center',
                      minHeight: 44,
                      padding: '8px 12px',
                      borderRadius: 4,
                      background: active ? 'var(--lk-panel)' : 'transparent',
                      border: 0,
                      color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                      fontSize: 11.5,
                      fontWeight: active ? 600 : 500,
                      lineHeight: 1.25,
                      textAlign: 'center',
                      cursor: busy ? 'not-allowed' : 'pointer',
                      opacity: busy ? 0.55 : 1,
                      boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                      whiteSpace: 'normal',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <InlineStatus compact>
            Escolha o recurso e a versão que deseja disponibilizar no Marketplace. Agentes e agências ainda não têm exportação completa para publicação. Plugins
            ainda não têm publicação por este diálogo. MCPs, Harness, comandos, providers e modelos não são tipos publicáveis no Marketplace.
          </InlineStatus>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <fieldset style={{ ...fieldsetStyle, flex: '1 1 260px' }}>
              <legend id="marketplace-publish-artifact-label" style={labelStyle}>
                {artifactLabel(type)} a empacotar
              </legend>
              {(type === 'theme' || type === 'iconTheme') && (
                <div style={typeTabsStyle}>
                  {[
                    { id: 'new' as const, label: 'Criar novo' },
                    { id: 'existing' as const, label: 'Existente' },
                  ].map((opt) => {
                    const active = visualMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setVisualMode(opt.id);
                          setEntityId('');
                          setErrorMessage(null);
                        }}
                        aria-pressed={active}
                        aria-label={
                          opt.id === 'new' ? `Criar novo ${artifactLabel(type).toLowerCase()}` : `Usar ${artifactLabel(type).toLowerCase()} existente`
                        }
                        disabled={busy}
                        style={{
                          alignItems: 'center',
                          display: 'flex',
                          justifyContent: 'center',
                          minHeight: 44,
                          padding: '8px 12px',
                          borderRadius: 4,
                          background: active ? 'var(--lk-panel)' : 'transparent',
                          border: 0,
                          color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                          fontSize: 11.5,
                          fontWeight: active ? 600 : 500,
                          lineHeight: 1.25,
                          textAlign: 'center',
                          cursor: busy ? 'not-allowed' : 'pointer',
                          opacity: busy ? 0.55 : 1,
                          boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                          whiteSpace: 'normal',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {type === 'theme' && visualMode === 'existing' ? (
                <select
                  value={entityId}
                  onChange={(event) => {
                    setEntityId(event.target.value);
                    setErrorMessage(null);
                  }}
                  disabled={busy || themesQuery.isLoading}
                  aria-labelledby="marketplace-publish-artifact-label"
                  aria-describedby={showEntityError ? 'marketplace-publish-entity-error' : 'marketplace-publish-description'}
                  aria-invalid={showEntityError || undefined}
                  required
                  style={controlStyle}
                >
                  <option value="" disabled>
                    {themesQuery.isLoading ? 'Carregando temas…' : 'Selecione um tema'}
                  </option>
                  {((themesQuery.data ?? []) as Array<Record<string, unknown>>).map((theme) => (
                    <option key={readString(theme.id, '')} value={readString(theme.id, '')}>
                      {readString(theme.name, 'Tema')}
                    </option>
                  ))}
                </select>
              ) : type === 'iconTheme' && visualMode === 'existing' ? (
                <select
                  value={entityId}
                  onChange={(event) => {
                    setEntityId(event.target.value);
                    setErrorMessage(null);
                  }}
                  disabled={busy || iconThemesQuery.isLoading}
                  aria-labelledby="marketplace-publish-artifact-label"
                  aria-describedby={showEntityError ? 'marketplace-publish-entity-error' : 'marketplace-publish-description'}
                  aria-invalid={showEntityError || undefined}
                  required
                  style={controlStyle}
                >
                  <option value="" disabled>
                    {iconThemesQuery.isLoading ? 'Carregando temas de ícones…' : 'Selecione um tema de ícones'}
                  </option>
                  {((iconThemesQuery.data ?? []) as Array<Record<string, unknown>>).map((iconTheme) => (
                    <option key={readString(iconTheme.id, '')} value={readString(iconTheme.id, '')}>
                      {readString(iconTheme.name, 'Tema de ícones')}
                    </option>
                  ))}
                </select>
              ) : type === 'theme' || type === 'iconTheme' ? (
                <div style={fieldHelpStyle}>Preencha os campos abaixo para gerar o artefato antes da publicação.</div>
              ) : type === 'tool' || type === 'toolPack' ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  <select
                    value={projectId}
                    onChange={(event) => {
                      setProjectId(event.target.value);
                      setEntityId('');
                    }}
                    style={controlStyle}
                  >
                    <option value="">Selecione o projeto</option>
                    {(projectsQuery.data ?? []).map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={entityId}
                    onChange={(event) => setEntityId(event.target.value)}
                    disabled={!projectId || toolCatalog.isLoading}
                    style={controlStyle}
                  >
                    <option value="">{toolCatalog.isLoading ? 'Carregando…' : `Selecione ${artifactLabel(type).toLowerCase()}`}</option>
                    {(type === 'tool' ? (toolCatalog.data?.tools ?? []) : (toolCatalog.data?.packs ?? [])).map((item) => (
                      <option key={item.ref ?? item.id} value={item.ref ?? ''}>
                        {item.displayName ?? item.name} · {item.version}
                      </option>
                    ))}
                  </select>
                  <label style={fieldStyle}>
                    <span style={labelStyle}>Preço em centavos (0 = gratuito)</span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={priceMinor}
                      onChange={(event) => setPriceMinor(Math.max(0, Number(event.target.value) || 0))}
                      style={controlStyle}
                    />
                  </label>
                  <label style={fieldStyle}>
                    <span style={labelStyle}>Licença</span>
                    <input
                      value={licenseCode}
                      onChange={(event) => setLicenseCode(event.target.value)}
                      pattern="[A-Za-z0-9.+-]{1,64}"
                      placeholder="MIT"
                      required
                      style={controlStyle}
                    />
                    <span style={fieldHelpStyle}>Identificador SPDX ou proprietary.</span>
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, color: 'var(--lk-fg-2)' }}>
                    <input type="checkbox" checked={redistributionAttested} onChange={(event) => setRedistributionAttested(event.target.checked)} required />
                    Confirmo que possuo o direito de redistribuir este artefato e seus arquivos.
                  </label>
                </div>
              ) : (
                <EntityPicker
                  type={type}
                  value={entityId}
                  onChange={(id) => {
                    setEntityId(id);
                    setErrorMessage(null);
                  }}
                  disabled={busy}
                  invalid={showEntityError}
                  labelledBy="marketplace-publish-artifact-label"
                  describedBy={showEntityError ? 'marketplace-publish-entity-error' : 'marketplace-publish-description'}
                />
              )}
              {showEntityError && (
                <div id="marketplace-publish-entity-error" role="alert" style={fieldErrorStyle}>
                  Selecione o {artifactLabel(type).toLowerCase()} que será empacotado.
                </div>
              )}
            </fieldset>
            <label style={{ ...fieldStyle, flex: '1 1 130px' }}>
              <span style={labelStyle}>Versão</span>
              <input
                value={semver}
                onChange={(e) => {
                  setSemver(e.target.value);
                  setErrorMessage(null);
                }}
                disabled={busy}
                placeholder="1.0.0"
                inputMode="text"
                aria-describedby={showSemverError ? 'marketplace-publish-semver-error' : 'marketplace-publish-semver-help'}
                aria-invalid={showSemverError || undefined}
                required
                style={{ ...controlStyle, fontFamily: 'var(--lk-ff-mono)' }}
              />
              <span id="marketplace-publish-semver-help" style={fieldHelpStyle}>
                Use três números separados por pontos, por exemplo 1.0.0. Aumente a versão ao publicar uma atualização.
              </span>
              {showSemverError && (
                <span id="marketplace-publish-semver-error" role="alert" style={fieldErrorStyle}>
                  Use uma versão no formato 1.0.0 ou 1.2.0-beta.
                </span>
              )}
            </label>
          </div>

          {type === 'theme' && visualMode === 'new' && (
            <fieldset style={fieldsetStyle} disabled={busy}>
              <legend style={labelStyle}>Tokens do tema</legend>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 96px), 1fr))',
                  gap: 10,
                }}
              >
                <ColorField label="Fundo" value={themeBackground} onChange={setThemeBackground} disabled={busy} />
                <ColorField label="Painel" value={themePanel} onChange={setThemePanel} disabled={busy} />
                <ColorField label="Texto" value={themeForeground} onChange={setThemeForeground} disabled={busy} />
                <ColorField label="Acento" value={themeAccent} onChange={setThemeAccent} disabled={busy} />
                <ColorField label="Borda" value={themeBorder} onChange={setThemeBorder} disabled={busy} />
                <label style={fieldStyle}>
                  <span style={labelStyle}>Modo</span>
                  <select
                    value={themeModeHint}
                    onChange={(event) => setThemeModeHint(event.target.value as typeof themeModeHint)}
                    disabled={busy}
                    style={controlStyle}
                  >
                    <option value="dark">Escuro</option>
                    <option value="light">Claro</option>
                  </select>
                </label>
              </div>
            </fieldset>
          )}

          {type === 'iconTheme' && visualMode === 'new' && (
            <fieldset style={fieldsetStyle} disabled={busy}>
              <legend style={labelStyle}>SVGs do tema de ícones</legend>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
                  gap: 10,
                }}
              >
                <SvgField label="Pasta" value={folderSvg} onChange={setFolderSvg} disabled={busy} />
                <SvgField label="Arquivo" value={fileSvg} onChange={setFileSvg} disabled={busy} />
                <SvgField label=".ts/.tsx" value={typescriptSvg} onChange={setTypescriptSvg} disabled={busy} />
                <SvgField label=".json" value={jsonSvg} onChange={setJsonSvg} disabled={busy} />
              </div>
            </fieldset>
          )}

          <label style={fieldStyle}>
            <span style={labelStyle}>Título público do listing</span>
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setErrorMessage(null);
              }}
              disabled={busy}
              maxLength={200}
              placeholder={type === 'toolPack' ? 'Ex.: Ferramentas para relatórios' : 'Ex.: Conversor de CSV para JSON'}
              aria-describedby={showTitleError ? 'marketplace-publish-title-error' : 'marketplace-publish-description'}
              aria-invalid={showTitleError || undefined}
              required
              style={controlStyle}
            />
            {showTitleError && (
              <span id="marketplace-publish-title-error" role="alert" style={fieldErrorStyle}>
                Informe o título público do listing.
              </span>
            )}
          </label>

          <label style={fieldStyle}>
            <span style={labelStyle}>Descrição pública</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setErrorMessage(null);
              }}
              disabled={busy}
              placeholder={
                type === 'toolPack'
                  ? 'Ex.: Conjunto de tools para preparar dados e gerar relatórios.'
                  : 'Ex.: Converte uma tabela CSV em JSON preservando os nomes das colunas.'
              }
              aria-describedby={showDescriptionError ? 'marketplace-publish-description-error' : 'marketplace-publish-description'}
              aria-invalid={showDescriptionError || undefined}
              required
              style={{
                ...inputStyle,
                padding: '10px 12px',
                height: 'auto',
                minHeight: 78,
                resize: 'vertical',
                fontSize: 12,
                overflowWrap: 'anywhere',
              }}
            />
            {showDescriptionError && (
              <span id="marketplace-publish-description-error" role="alert" style={fieldErrorStyle}>
                Descreva o que este listing entrega para quem instalar.
              </span>
            )}
          </label>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <label style={{ ...fieldStyle, flex: '1 1 220px' }}>
              <span style={labelStyle}>Tags (até 10, separadas por vírgula)</span>
              <input
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                disabled={busy}
                placeholder="pesquisa, análise, vendas"
                aria-describedby="marketplace-publish-tags-help"
                style={controlStyle}
              />
              <span id="marketplace-publish-tags-help" style={fieldHelpStyle}>
                As dez primeiras tags válidas serão enviadas.
              </span>
            </label>
          </div>

          {busy && (
            <div id="marketplace-publish-status">
              <InlineStatus icon={isPackaging ? 'Box' : 'Market'} compact>
                {isPackaging ? 'Gerando o pacote local antes da publicação.' : 'Enviando o listing para o marketplace.'}
              </InlineStatus>
            </div>
          )}
          {!busy && errorMessage && (
            <div id="marketplace-publish-status">
              <InlineStatus tone="error" title="Não foi possível publicar" compact>
                {errorMessage}
              </InlineStatus>
            </div>
          )}
        </div>

        <div style={modalFooterStyle}>
          <Button size="sm" onClick={onClose} disabled={busy} type="button">
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} disabled={busy} type="submit">
            {busy ? busyLabel : 'Publicar listing'}
          </Button>
        </div>
      </form>
    </div>
  );
  return typeof document === 'undefined' ? overlay : createPortal(overlay, document.body);
}

/**
 * EntityPicker — native select powered por queries agnostic do tipo. Evita
 * pedir o UUID raw do usuário; para skills (ainda não suportadas no
 * AgentAgencyPicker canônico) usa `skillRouter.querySkills` direto.
 */
function EntityPicker({
  type,
  value,
  onChange,
  disabled = false,
  invalid = false,
  labelledBy,
  describedBy,
}: {
  type: ListingType;
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  labelledBy?: string;
  describedBy?: string;
}) {
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, {
    enabled: type === 'agent',
  });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, {
    enabled: type === 'agency',
  });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery({}, { enabled: type === 'skill' });

  const options = (() => {
    if (type === 'agent')
      return ((agentsQuery.data ?? []) as Array<Record<string, unknown>>).map((a) => ({
        id: readString(a.id, ''),
        label: readString(a.name, 'Agente sem nome'),
      }));
    if (type === 'agency')
      return ((agenciesQuery.data ?? []) as Array<Record<string, unknown>>).map((a) => ({
        id: readString(a.id, ''),
        label: readString(a.name, 'Agência sem nome'),
      }));
    return ((skillsQuery.data ?? []) as Array<Record<string, unknown>>).map((s) => ({
      id: readString(s.id, ''),
      label: readString(s.name, 'Skill sem nome'),
    }));
  })();

  const isLoading = type === 'agent' ? agentsQuery.isLoading : type === 'agency' ? agenciesQuery.isLoading : skillsQuery.isLoading;
  const artifactName = artifactLabel(type).toLowerCase();

  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled || isLoading}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      required
      style={{ ...controlStyle, fontFamily: 'var(--lk-ff-mono)' }}
    >
      <option value="" disabled>
        {isLoading ? 'Carregando opções…' : options.length === 0 ? `Nenhum ${artifactName} disponível para empacotar` : `Selecione um ${artifactName}`}
      </option>
      {options.map((opt) => (
        <option key={opt.id} value={opt.id}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

function ColorField({ label, value, onChange, disabled = false }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  return (
    <label style={fieldStyle}>
      <span style={labelStyle}>{label}</span>
      <input type="color" value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} style={{ ...controlStyle, padding: 4 }} />
    </label>
  );
}

function SvgField({ label, value, onChange, disabled = false }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  return (
    <label style={fieldStyle}>
      <span style={labelStyle}>{label}</span>
      <textarea
        rows={4}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        style={{
          ...inputStyle,
          height: 92,
          padding: 8,
          fontSize: 11,
          fontFamily: 'var(--lk-ff-mono)',
          overflowWrap: 'anywhere',
        }}
      />
    </label>
  );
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

function buildIconThemeDefinition({
  folderSvg,
  fileSvg,
  typescriptSvg,
  jsonSvg,
}: {
  folderSvg: string;
  fileSvg: string;
  typescriptSvg: string;
  jsonSvg: string;
}) {
  return {
    iconDefinitions: {
      file: { iconPath: toSvgDataUri(fileSvg) },
      folder: { iconPath: toSvgDataUri(folderSvg) },
      folderOpen: { iconPath: toSvgDataUri(folderSvg) },
      typescript: { iconPath: toSvgDataUri(typescriptSvg) },
      json: { iconPath: toSvgDataUri(jsonSvg) },
      markdown: { iconPath: toSvgDataUri(DEFAULT_MARKDOWN_SVG) },
    },
    file: 'file',
    folder: 'folder',
    folderExpanded: 'folderOpen',
    fileExtensions: {
      ts: 'typescript',
      tsx: 'typescript',
      json: 'json',
      md: 'markdown',
      mdx: 'markdown',
    },
    fileNames: {
      'package.json': 'json',
      'tsconfig.json': 'json',
    },
    folderNames: {
      src: 'folder',
      test: 'folder',
      tests: 'folder',
    },
    folderNamesExpanded: {},
    languageIds: {
      typescript: 'typescript',
      typescriptreact: 'typescript',
      json: 'json',
      markdown: 'markdown',
    },
    fonts: [],
  };
}

function themeEntityToArtifact(theme: AppearanceThemeEntityLike, semver: string) {
  return {
    manifestVersion: '1.0' as const,
    type: 'theme' as const,
    name: theme.name,
    description: theme.description ?? undefined,
    semver,
    modeHint: 'dark' as const,
    tokens: theme.tokens,
    background: theme.background ?? undefined,
    ui: theme.ui ?? undefined,
    editor: theme.editor ?? undefined,
    preview: theme.preview ?? undefined,
  };
}

function iconEntityToArtifact(iconTheme: AppearanceIconEntityLike, semver: string) {
  return {
    manifestVersion: '1.0' as const,
    type: 'iconTheme' as const,
    name: iconTheme.name,
    description: iconTheme.description ?? undefined,
    semver,
    fileIcons: {},
    folderIcons: {},
    definition: iconTheme.definition,
    assets: iconTheme.assets ?? {},
    fallback: {
      file: readFallbackIcon(iconTheme.fallback?.file, 'File'),
      folder: readFallbackIcon(iconTheme.fallback?.folder, 'Folder'),
      folderOpen: readFallbackIcon(iconTheme.fallback?.folderOpen, 'Folder'),
    },
  };
}

function readFallbackIcon(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function toSvgDataUri(svg: string): string {
  const trimmed = svg.trim();
  if (!trimmed.startsWith('<svg')) throw new Error('SVG inválido: o desenho deve começar com <svg.');
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(trimmed)))}`;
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

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true');
}

function focusFirstDialogControl(dialog: HTMLElement | null) {
  window.setTimeout(() => {
    const focusable = getFocusableElements(dialog);
    const firstTaskControl = focusable.find((element) => !element.getAttribute('aria-label')?.toLowerCase().startsWith('fechar diálogo')) ?? focusable[0];
    (firstTaskControl ?? dialog)?.focus();
  }, 0);
}

function handleDialogKeydown(event: KeyboardEvent, dialog: HTMLElement | null, busy: boolean, onClose: () => void) {
  if (event.key === 'Escape') {
    if (!busy) onClose();
    return;
  }

  if (event.key !== 'Tab') return;
  const focusable = getFocusableElements(dialog);
  if (focusable.length === 0) {
    event.preventDefault();
    dialog?.focus();
    return;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function artifactLabel(type: ListingType): string {
  if (type === 'agency') return 'Agência';
  if (type === 'agent') return 'Agente';
  if (type === 'skill') return 'Skill';
  if (type === 'theme') return 'Tema';
  if (type === 'tool') return 'Tool';
  if (type === 'toolPack') return 'Tool pack';
  return 'Tema de ícones';
}

export function toolEntityToArtifact(tool: Record<string, unknown>) {
  return {
    schemaVersion: 1,
    type: 'tool',
    ref: tool.ref,
    name: tool.displayName ?? tool.name,
    runtimeName: tool.runtimeName,
    description: tool.description,
    version: tool.version,
    inputSchema: tool.parametersSchema,
    outputSchema: tool.outputSchema,
    executor: tool.executor,
    permissions: tool.permissionManifest,
    compatibility: tool.compatibility,
    publisher: null,
    source: { type: 'local' },
  };
}

export async function publishToolArtifact({
  artifact,
  type,
  priceMinor,
  licenseCode,
  redistributionAttested,
  support,
  getAccessToken,
}: {
  artifact: Record<string, unknown>;
  type: 'tool' | 'toolPack';
  priceMinor: number;
  licenseCode: string;
  redistributionAttested: boolean;
  support: { title: string; description: string; tags: string[] };
  getAccessToken: () => Promise<string | null>;
}) {
  if (!SEMVER_REGEX.test(String(artifact.version ?? ''))) throw new Error('O manifesto deve usar a mesma versão semver informada no formulário.');
  if (!/^[A-Za-z0-9-.+]{1,64}$/.test(licenseCode)) throw new Error('Informe uma licença SPDX válida ou proprietary.');
  if (!redistributionAttested) throw new Error('É necessário atestar o direito de redistribuição.');
  const zip = new JSZip();
  zip.file(type === 'tool' ? 'tool.json' : 'tool-pack.json', JSON.stringify({ artifact }, null, 2), { date: new Date(0) });
  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
  });
  const archive = Uint8Array.from(bytes).buffer;
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', archive))].map((value) => value.toString(16).padStart(2, '0')).join('');
  const token = await getAccessToken();
  if (!token) throw new Error('Faça login para publicar no Marketplace.');
  const tenantId = localStorage.getItem('lilka:active-tenant-id');
  if (!tenantId) throw new Error('Selecione um tenant antes de publicar.');
  const origin = resolveApiRestOrigin();
  const headers = {
    authorization: `Bearer ${token}`,
    'x-lilka-tenant-id': tenantId,
    'content-type': 'application/json',
    'idempotency-key': `publish:${artifact.ref}:${artifact.version}:${digest}`,
  };
  const response = await fetch(`${origin}/v1/marketplace/submissions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      artifactRef: artifact.ref,
      version: artifact.version,
      digest,
      priceMinor,
      currency: 'USD',
      licenseCode,
      permissions: artifact.permissions,
      support,
      artifactType: type,
      pluginMetadata: { artifactType: type, redistributionAttested },
    }),
  });
  const created = await response.json();
  if (!response.ok) throw new Error(created.message ?? 'Falha ao criar submissão.');
  const uploaded = await fetch(created.uploadUrl, {
    method: 'PUT',
    body: archive,
  });
  if (!uploaded.ok) throw new Error('Falha ao enviar archive para o storage privado.');
  const confirmed = await fetch(`${origin}/v1/marketplace/submissions/${created.submission.id}/confirm`, { method: 'POST', headers, body: JSON.stringify({}) });
  const submission = await confirmed.json();
  if (!confirmed.ok) throw new Error(submission.message ?? 'Falha ao validar submissão.');
  if (submission.status === 'rejected') throw new Error(submission.error ?? 'O pacote foi rejeitado na validação. Revise o artefato e tente novamente.');
  return submission;
}

const DEFAULT_FOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#bd93f9" d="M6 16a6 6 0 0 1 6-6h15l6 6h19a6 6 0 0 1 6 6v3H6z"/><path fill="#8be9fd" d="M6 24h52v25a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6z"/></svg>`;

const DEFAULT_FILE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#f8f8f2" d="M16 6h23l9 9v43H16z"/><path fill="#d6d6d0" d="M39 6v11h9"/></svg>`;

const DEFAULT_TYPESCRIPT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#3178c6" d="M8 8h48v48H8z"/><path fill="#fff" d="M18 25h25v6h-9v21h-7V31h-9z"/></svg>`;

const DEFAULT_JSON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#f1fa8c" d="M16 6h24l8 8v44H16z"/><path fill="#282a36" d="M25 42c-4 0-7-3-7-8s3-8 7-8v5c-1 0-2 1-2 3s1 3 2 3zm14 0v-5c1 0 2-1 2-3s-1-3-2-3v-5c4 0 7 3 7 8s-3 8-7 8z"/></svg>`;

const DEFAULT_MARKDOWN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#8be9fd" d="M8 12h48v40H8z"/><path fill="#282a36" d="M16 40V24h6l5 6 5-6h6v16h-6v-8l-5 6-5-6v8zm28 0 8-8h-5v-8h-6v8h-5z"/></svg>`;
